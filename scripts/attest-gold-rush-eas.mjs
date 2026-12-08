/**
 * Submit Gold Rush Discrepancy Arbitration Attestation to EAS (Ethereum Attestation Service) on Sepolia
 * Schema UID: 0x351bc4ecf778660c8de0d42eb111e758469e1fe5ffc1b993899e399c9c056741
 * Attester: Praman Desk Contributor Wallet (0x98021b20Efdb7ae2C57366010a6E0fDE207b4466)
 * Responding to Bangdrop's cross-team collaboration invitation on Telegraph Discord.
 */

import fs from 'node:fs';
import { createPublicClient, createWalletClient, http, parseAbi, encodeAbiParameters, parseAbiParameters } from 'viem';
import { sepolia } from 'viem/chains';
import { loadOrCreateWallet } from './init-wallet.mjs';

const RPC = 'https://ethereum-sepolia-rpc.publicnode.com';
const EAS_CONTRACT = '0xC2679fBD37d54388Ce493F1DB75320D236e1815e';
const SCHEMA_UID = '0x351bc4ecf778660c8de0d42eb111e758469e1fe5ffc1b993899e399c9c056741';

const abi = parseAbi([
  'struct AttestationRequestData { address recipient; uint64 expirationTime; bool revocable; bytes32 refUID; bytes data; uint256 value; }',
  'struct AttestationRequest { bytes32 schema; AttestationRequestData data; }',
  'function attest(AttestationRequest calldata request) external payable returns (bytes32)'
]);

async function main() {
  const { account, address } = loadOrCreateWallet();
  const publicClient = createPublicClient({ chain: sepolia, transport: http(RPC) });
  const walletClient = createWalletClient({ account, chain: sepolia, transport: http(RPC) });

  console.log(`Submitting EAS Attestation from ${address}...`);

  // Truth-verified paid receipt in evidence/escrow-specialist-5apps.json (lines 847-930):
  // Paid $0.03 to ChainSight (#6204) for Mount Morgan Mine GSQ Site 494270;
  // Miner returned 2.5M oz Au & 2.5M t Cu (1904-1990) vs primary GSQ record ~262t (~8.4M oz) Au & 387,000t Cu (1882-1990).
  // Schema enum on Sepolia: verdict 1 = verified match, verdict 2 = mismatch vs primary truth source.
  const intent = 'SATELLITE_IMAGERY_ANALYSIS_GENERAL';
  const minerId = 6204n;
  const signalDigest = '0x1efa2ec75817252ccfe05f4489c540c9df38885a31f0974145ee553b39278acf';
  const verdict = 2;
  const truthStatement = 'Queensland GSQ Site 494270 (Mount Morgan): ~262t (~8.4M oz) Au & 387,000t Cu (1882-1990); Miner #6204 receipt 0x9c773db9 claimed 2.5M oz Au & 2.5M t Cu';

  const encodedData = encodeAbiParameters(
    parseAbiParameters('string intent, uint256 minerId, bytes32 signal, uint8 verdict, string truthSource'),
    [intent, minerId, signalDigest, verdict, truthStatement]
  );

  const request = {
    schema: SCHEMA_UID,
    data: {
      recipient: '0x0000000000000000000000000000000000000000',
      expirationTime: 0n,
      revocable: true,
      refUID: '0x0000000000000000000000000000000000000000000000000000000000000000',
      data: encodedData,
      value: 0n
    }
  };

  const hash = await walletClient.writeContract({
    address: EAS_CONTRACT,
    abi,
    functionName: 'attest',
    args: [request]
  });

  console.log(`Transaction broadcast: https://sepolia.etherscan.io/tx/${hash}`);
  console.log('Waiting for receipt...');

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  console.log(`Transaction confirmed in block ${receipt.blockNumber} (Status: ${receipt.status})`);

  // Find Attested event log
  // Attested(address indexed recipient, address indexed attester, bytes32 uid, bytes32 indexed schemaUID)
  // Topic 0: 0x8bf46bf4cfd674fa735a3d63ec1c9ad4153f033c290341f3a588b75685141b35
  const attestedLog = receipt.logs.find(
    l => l.address.toLowerCase() === EAS_CONTRACT.toLowerCase() &&
         l.topics[0] === '0x8bf46bf4cfd674fa735a3d63ec1c9ad4153f033c290341f3a588b75685141b35'
  );

  let attestationUID = null;
  if (attestedLog) {
    attestationUID = attestedLog.data;
    console.log(`EAS Attestation UID: ${attestationUID}`);
    console.log(`EAS Scan: https://sepolia.easscan.org/attestation/view/${attestationUID}`);
  }

  const record = {
    recordedAt: new Date().toISOString(),
    network: 'sepolia',
    easContract: EAS_CONTRACT,
    schemaUid: SCHEMA_UID,
    attester: address,
    intent,
    minerId: minerId.toString(),
    signal: signalDigest,
    receiptHash: '0x9c773db9291326d85be14bb4fcff486954fa45069fcdeef948c793340952aec4',
    verdict,
    truthSource: truthStatement,
    txHash: hash,
    txUrl: `https://sepolia.etherscan.io/tx/${hash}`,
    blockNumber: receipt.blockNumber.toString(),
    status: receipt.status,
    attestationUid: attestationUID,
    easScanUrl: attestationUID ? `https://sepolia.easscan.org/attestation/view/${attestationUID}` : null
  };
  fs.writeFileSync('evidence/takar-eas-attestation.json', JSON.stringify(record, null, 2) + '\n');
  console.log('Saved evidence/takar-eas-attestation.json');

  return record;
}

main().catch(err => {
  console.error('Attestation failed:', err);
  process.exit(1);
});
