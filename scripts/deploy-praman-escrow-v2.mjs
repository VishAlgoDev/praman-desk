// Compile and deploy PramanEscrowV2 to Ethereum Sepolia from CONTRIBUTOR.
// Usage: node scripts/deploy-praman-escrow-v2.mjs [--compile-only]
import fs from 'node:fs';
import path from 'node:path';
import { formatEther } from 'viem';
import {
  compile, abiPath, deploymentPath, publicClient, walletClient, loadAccount,
  etherscanTx, etherscanAddr, CHAIN_ID
} from './praman-escrow-v2-lib.mjs';

const { abi, bytecode, warnings, solcVersion, sourceSha256, settings } = compile();
if (warnings.length) {
  console.warn('Compiler warnings:\n' + warnings.join('\n'));
}
fs.writeFileSync(abiPath, JSON.stringify(abi, null, 2) + '\n', 'utf8');
console.log(`Compiled PramanEscrowV2.sol (solc ${solcVersion}, ${(bytecode.length - 2) / 2} bytes, source sha256 ${sourceSha256})`);
if (process.argv.includes('--compile-only')) process.exit(0);

if (fs.existsSync(deploymentPath) && !process.argv.includes('--force')) {
  const prev = JSON.parse(fs.readFileSync(deploymentPath, 'utf8'));
  console.log(`Already deployed at ${prev.contractAddress} (use --force to redeploy).`);
  process.exit(0);
}

const client = publicClient();
const deployer = loadAccount('CONTRIBUTOR_PRIVATE_KEY', 'CONTRIBUTOR_ADDRESS');
const chainId = await client.getChainId();
if (chainId !== CHAIN_ID) throw new Error(`RPC chainId ${chainId} is not Sepolia`);
const bal = await client.getBalance({ address: deployer.address });
console.log(`Deployer ${deployer.address}: ${formatEther(bal)} ETH`);
if (bal < 3_000_000_000_000_000n) throw new Error('Deployer has < 0.003 Sepolia ETH');

const hash = await walletClient(deployer).deployContract({ abi, bytecode, args: [] });
console.log(`Deploy tx ${hash}`);
const rcpt = await client.waitForTransactionReceipt({ hash });
if (rcpt.status !== 'success' || !rcpt.contractAddress) throw new Error(`Deploy failed: status ${rcpt.status}`);

const evidence = {
  contract: 'PramanEscrowV2',
  network: 'ethereum-sepolia',
  chainId: CHAIN_ID,
  contractAddress: rcpt.contractAddress,
  deployer: deployer.address,
  deployTxHash: hash,
  deployBlockNumber: Number(rcpt.blockNumber),
  gasUsed: Number(rcpt.gasUsed),
  compiler: { solc: solcVersion, settings },
  source: 'contracts/PramanEscrowV2.sol',
  sourceSha256,
  bytecodeBytes: (bytecode.length - 2) / 2,
  abi: 'contracts/PramanEscrowV2.abi.json',
  etherscanTx: etherscanTx(hash),
  etherscanAddress: etherscanAddr(rcpt.contractAddress),
  deployedAt: new Date().toISOString()
};
fs.mkdirSync(path.dirname(deploymentPath), { recursive: true });
fs.writeFileSync(deploymentPath, JSON.stringify(evidence, null, 2) + '\n', 'utf8');
console.log(`PramanEscrowV2 deployed at ${rcpt.contractAddress} (block ${rcpt.blockNumber})`);
