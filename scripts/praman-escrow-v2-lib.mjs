// Shared helpers for PramanEscrowV2 scripts: compile, key loading, digests, signing.
// Private keys are read from .env inside this module only and are never printed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import solc from 'solc';
import {
  createPublicClient,
  createWalletClient,
  http,
  fallback,
  encodeAbiParameters,
  encodePacked,
  keccak256,
  parseAbi
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const rootDir = path.resolve(__dirname, '..');
export const contractPath = path.join(rootDir, 'contracts', 'PramanEscrowV2.sol');
export const abiPath = path.join(rootDir, 'contracts', 'PramanEscrowV2.abi.json');
export const deploymentPath = path.join(rootDir, 'evidence', 'praman-escrow-v2-deployment.json');
export const receiptsPath = path.join(rootDir, 'evidence', 'praman-escrow-v2-receipts.json');

export const TEST_USDC = '0xcc194e1a843B658526D0D5C431f670028582Ae17';
export const CHAIN_ID = 11155111;
export const RPCS = [
  'https://ethereum-sepolia-rpc.publicnode.com',
  'https://1rpc.io/sepolia'
];
export const etherscanTx = (h) => `https://sepolia.etherscan.io/tx/${h}`;
export const etherscanAddr = (a) => `https://sepolia.etherscan.io/address/${a}`;

export const erc20Abi = parseAbi([
  'function balanceOf(address account) external view returns (uint256)',
  'function allowance(address owner, address spender) external view returns (uint256)',
  'function approve(address spender, uint256 amount) external returns (bool)'
]);

export const STATE_LABELS = [
  'None', 'Funded', 'DeliverableSubmitted', 'Rejected',
  'Settled', 'SettledSplit', 'RejectedRefunded', 'ExpiredRefunded'
];

export function compile() {
  const source = fs.readFileSync(contractPath, 'utf8');
  const input = {
    language: 'Solidity',
    sources: { 'PramanEscrowV2.sol': { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: 'paris',
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } }
    }
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const diagnostics = output.errors || [];
  const errors = diagnostics.filter((e) => e.severity === 'error');
  const warnings = diagnostics.filter((e) => e.severity !== 'error');
  if (errors.length) {
    throw new Error('solc errors:\n' + errors.map((e) => e.formattedMessage).join('\n'));
  }
  const c = output.contracts['PramanEscrowV2.sol'].PramanEscrowV2;
  return {
    abi: c.abi,
    bytecode: `0x${c.evm.bytecode.object}`,
    warnings: warnings.map((w) => w.formattedMessage),
    solcVersion: solc.version(),
    sourceSha256: crypto.createHash('sha256').update(source).digest('hex'),
    settings: input.settings
  };
}

function readEnv() {
  return fs.readFileSync(path.join(rootDir, '.env'), 'utf8');
}

/** Load an account from .env by key name; checks it matches the published address. */
export function loadAccount(keyName, addressName) {
  const raw = readEnv();
  const pk = raw.match(new RegExp(`^${keyName}=(0x[0-9a-fA-F]{64})`, 'm'));
  if (!pk) throw new Error(`${keyName} missing from .env`);
  const account = privateKeyToAccount(pk[1]);
  const addr = raw.match(new RegExp(`^${addressName}=(0x[0-9a-fA-F]{40})`, 'm'));
  if (addr && addr[1].toLowerCase() !== account.address.toLowerCase()) {
    throw new Error(`${keyName} does not derive ${addressName}`);
  }
  return account;
}

export function loadRoles() {
  return {
    buyer: loadAccount('CONTRIBUTOR_PRIVATE_KEY', 'CONTRIBUTOR_ADDRESS'),
    seller: loadAccount('AUX_CONTRIBUTOR_PRIVATE_KEY', 'AUX_CONTRIBUTOR_ADDRESS'),
    arbiter: loadAccount('AUX3_CONTRIBUTOR_PRIVATE_KEY', 'AUX3_CONTRIBUTOR_ADDRESS')
  };
}

const transport = () => fallback(RPCS.map((u) => http(u, { timeout: 30_000, retryCount: 2 })));
export const publicClient = () => createPublicClient({ chain: sepolia, transport: transport() });
export const walletClient = (account) => createWalletClient({ account, chain: sepolia, transport: transport() });

/** Off-chain mirror of PramanEscrowV2.attestationDigest. */
export function attestationDigest({ chainId = CHAIN_ID, escrow, dealId, deliverableDigest, sellerAmount, buyerRefund, wasmDigest, receiptsMerkleRoot, wasmScoreBps, evalNonce }) {
  return keccak256(encodeAbiParameters(
    [
      { type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'bytes32' },
      { type: 'uint256' }, { type: 'uint256' }, { type: 'bytes32' }, { type: 'bytes32' },
      { type: 'uint16' }, { type: 'bytes32' }
    ],
    [BigInt(chainId), escrow, BigInt(dealId), deliverableDigest, sellerAmount, buyerRefund, wasmDigest, receiptsMerkleRoot, wasmScoreBps, evalNonce]
  ));
}

/** Off-chain mirror of PramanEscrowV2.rejectionDigest. */
export function rejectionDigest({ chainId = CHAIN_ID, escrow, dealId, revision, deliverableDigest, reasonHash }) {
  const typehash = keccak256(new TextEncoder().encode('PramanEscrowV2.Reject'));
  return keccak256(encodeAbiParameters(
    [
      { type: 'bytes32' }, { type: 'uint256' }, { type: 'address' }, { type: 'uint256' },
      { type: 'uint32' }, { type: 'bytes32' }, { type: 'bytes32' }
    ],
    [typehash, BigInt(chainId), escrow, BigInt(dealId), revision, deliverableDigest, reasonHash]
  ));
}

/** EIP-191 personal_sign over the 32 raw digest bytes (what the contract verifies). */
export const signDigest = (account, digest) => account.signMessage({ message: { raw: digest } });

/** secp256k1 malleability: flip s -> n - s and v 27<->28. Same signer, high-s form. */
export function malleate(sig) {
  const N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
  const r = sig.slice(2, 66);
  const s = BigInt('0x' + sig.slice(66, 130));
  const v = parseInt(sig.slice(130, 132), 16);
  const s2 = (N - s).toString(16).padStart(64, '0');
  const v2 = (v === 27 ? 28 : 27).toString(16);
  return `0x${r}${s2}${v2}`;
}

/**
 * Sorted-pair keccak256 Merkle root (OpenZeppelin MerkleProof convention):
 * leaf_i = keccak256(txHash_i bytes); leaves sorted ascending; each parent =
 * keccak256(min(a,b) || max(a,b)); an odd last node is carried up unchanged.
 */
export function merkleRoot(txHashes) {
  let level = txHashes.map((h) => keccak256(h)).sort();
  const leaves = [...level];
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 === level.length) { next.push(level[i]); continue; }
      const [a, b] = [level[i], level[i + 1]].sort();
      next.push(keccak256(encodePacked(['bytes32', 'bytes32'], [a, b])));
    }
    level = next;
  }
  return { root: level[0], leaves };
}

export function wasmDigest() {
  const bytes = fs.readFileSync(path.join(rootDir, 'comparator', 'comparator.wasm'));
  return `0x${crypto.createHash('sha256').update(bytes).digest('hex')}`;
}

/** Simulate a call that must revert; returns { ok, errorName } where ok means it reverted with the expected error. */
export async function expectRevert(client, params, expectedError) {
  try {
    await client.simulateContract(params);
    return { ok: false, errorName: null, note: 'call did NOT revert' };
  } catch (err) {
    const name = findErrorName(err);
    return { ok: name === expectedError, errorName: name ?? 'unknown', note: name ? undefined : String(err.shortMessage || err.message).slice(0, 200) };
  }
}

function findErrorName(err) {
  let e = err;
  while (e) {
    if (e.data?.errorName) return e.data.errorName;
    e = e.cause;
  }
  return null;
}
