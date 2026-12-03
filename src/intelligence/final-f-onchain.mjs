/**
 * ONCHAIN_TX_LOOKUP_GENERAL answer layer (EVM).
 * Detects the chain named in the question text (Base Sepolia, Arbitrum, Polygon PoS, ...), tries it first and then the
 * chain parameter, and answers what was asked: success/revert, gas and fee, token transfer vs contract call.
 * Solana signatures are delegated to the base handler.
 */
const RPC = {
  ethereum: ['https://eth.drpc.org', 'https://ethereum-rpc.publicnode.com', 'https://rpc.mevblocker.io', 'https://eth-mainnet.public.blastapi.io'],
  sepolia: ['https://ethereum-sepolia-rpc.publicnode.com', 'https://1rpc.io/sepolia', 'https://gateway.tenderly.co/public/sepolia', 'https://eth-sepolia.public.blastapi.io', 'https://rpc.sepolia.org'],
  base: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com', 'https://base.drpc.org'],
  'base-sepolia': ['https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com', 'https://base-sepolia.drpc.org'],
  arbitrum: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com', 'https://arbitrum.drpc.org'],
  'arbitrum-sepolia': ['https://sepolia-rollup.arbitrum.io/rpc', 'https://arbitrum-sepolia-rpc.publicnode.com', 'https://arbitrum-sepolia.drpc.org'],
  optimism: ['https://mainnet.optimism.io', 'https://optimism-rpc.publicnode.com', 'https://optimism.drpc.org'],
  'op-sepolia': ['https://sepolia.optimism.io', 'https://optimism-sepolia-rpc.publicnode.com', 'https://optimism-sepolia.drpc.org'],
  polygon: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon-rpc.com', 'https://polygon.drpc.org'],
  'polygon-amoy': ['https://rpc-amoy.polygon.technology', 'https://polygon-amoy-bor-rpc.publicnode.com', 'https://polygon-amoy.drpc.org'],
  bsc: ['https://bsc-dataseed.binance.org', 'https://bsc-rpc.publicnode.com'],
  avalanche: ['https://api.avax.network/ext/bc/C/rpc', 'https://avalanche-c-chain-rpc.publicnode.com']
};
const META = {
  ethereum: { name: 'Ethereum mainnet', id: 1, sym: 'ETH', ex: 'https://etherscan.io/tx/' },
  sepolia: { name: 'Ethereum Sepolia', id: 11155111, sym: 'ETH', ex: 'https://sepolia.etherscan.io/tx/' },
  base: { name: 'Base', id: 8453, sym: 'ETH', ex: 'https://basescan.org/tx/' },
  'base-sepolia': { name: 'Base Sepolia', id: 84532, sym: 'ETH', ex: 'https://sepolia.basescan.org/tx/' },
  arbitrum: { name: 'Arbitrum One', id: 42161, sym: 'ETH', ex: 'https://arbiscan.io/tx/' },
  'arbitrum-sepolia': { name: 'Arbitrum Sepolia', id: 421614, sym: 'ETH', ex: 'https://sepolia.arbiscan.io/tx/' },
  optimism: { name: 'Optimism', id: 10, sym: 'ETH', ex: 'https://optimistic.etherscan.io/tx/' },
  'op-sepolia': { name: 'OP Sepolia', id: 11155420, sym: 'ETH', ex: 'https://sepolia-optimism.etherscan.io/tx/' },
  polygon: { name: 'Polygon PoS', id: 137, sym: 'POL', ex: 'https://polygonscan.com/tx/' },
  'polygon-amoy': { name: 'Polygon Amoy', id: 80002, sym: 'POL', ex: 'https://amoy.polygonscan.com/tx/' },
  bsc: { name: 'BNB Smart Chain', id: 56, sym: 'BNB', ex: 'https://bscscan.com/tx/' },
  avalanche: { name: 'Avalanche C-Chain', id: 43114, sym: 'AVAX', ex: 'https://snowtrace.io/tx/' }
};

export function chainFromText(t) {
  const s = String(t || '').toLowerCase();
  if (/base[\s-]+sepolia|84532/.test(s)) return 'base-sepolia';
  if (/arbitrum[\s-]+sepolia|421614/.test(s)) return 'arbitrum-sepolia';
  if (/(?:op|optimism)[\s-]+sepolia|11155420/.test(s)) return 'op-sepolia';
  if (/polygon[\s-]+amoy|\bamoy\b/.test(s)) return 'polygon-amoy';
  if (/\bsepolia\b|11155111/.test(s)) return 'sepolia';
  if (/arbitrum/.test(s)) return 'arbitrum';
  if (/optimism|op mainnet|\bop\s+chain\b/.test(s)) return 'optimism';
  if (/polygon|\bmatic\b|\bpos\b/.test(s)) return 'polygon';
  if (/\bon\s+base\b|\bbase\s+(?:mainnet|chain|network|l2)\b|\bbase\s+transaction\b/.test(s)) return 'base';
  if (/\bbsc\b|bnb\s+(?:smart\s+)?chain|binance\s+smart/.test(s)) return 'bsc';
  if (/avalanche|\bavax\b/.test(s)) return 'avalanche';
  if (/ethereum|\bmainnet\b|\beth\s+mainnet\b/.test(s)) return 'ethereum';
  return null;
}
function chainFromParam(c) {
  const s = String(c || '').toLowerCase().trim();
  if (!s) return null;
  const direct = { eth: 'ethereum', mainnet: 'ethereum', ethereum: 'ethereum', matic: 'polygon', 'polygon-pos': 'polygon', arb: 'arbitrum', 'arbitrum-one': 'arbitrum', op: 'optimism', 'op-mainnet': 'optimism', avax: 'avalanche', bnb: 'bsc', basesepolia: 'base-sepolia' };
  if (RPC[s]) return s;
  if (direct[s]) return direct[s];
  return chainFromText(s);
}

async function rpcBatch(url, calls, ms = 3500) {
  const body = calls.map((c, i) => ({ jsonrpc: '2.0', id: i + 1, method: c[0], params: c[1] }));
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`http ${r.status}`);
  const j = await r.json();
  if (!Array.isArray(j)) throw new Error('not batch');
  const out = calls.map((_, i) => j.find(x => x.id === i + 1));
  if (out.some(o => !o || o.error)) {
    // Some free nodes reject batches: surface as failure so the next node is used
    throw new Error('rpc error');
  }
  return out.map(o => o.result);
}
async function rpcOne(url, method, params, ms = 3000) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`http ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error('rpc error');
  return j.result;
}

/** Query all RPCs of a chain concurrently. Returns {tx, receipt, rpc} | {notFound:true} | {unavailable:true}. */
async function fetchTx(chain, hash) {
  const r = await fetchTxOnce(chain, hash);
  if (r.tx && !r.receipt && r.tx.blockNumber) {
    // A node knew the transaction but returned no receipt: ask every node for the receipt before calling it pending
    for (let attempt = 0; attempt < 2 && !r.receipt; attempt++) {
      try {
        r.receipt = await Promise.any((RPC[chain] || []).map(async u => {
          const x = await rpcOne(u, 'eth_getTransactionReceipt', [hash], 3000);
          if (!x) throw new Error('null');
          return x;
        }));
      } catch {}
    }
  }
  return r;
}
async function fetchTxOnce(chain, hash) {
  const urls = RPC[chain] || [];
  if (!urls.length) return { unavailable: true };
  return new Promise(resolve => {
    let pending = urls.length;
    let nulls = 0;
    let soft = null;
    const done = v => resolve(v);
    urls.forEach(async url => {
      try {
        const [tx, receipt] = await rpcBatch(url, [['eth_getTransactionByHash', [hash]], ['eth_getTransactionReceipt', [hash]]]);
        if (tx && (receipt || !tx.blockNumber)) return done({ tx, receipt, rpc: url });
        if (tx) soft = soft || { tx, receipt, rpc: url }; else nulls++;
      } catch {
        try {
          const tx = await rpcOne(url, 'eth_getTransactionByHash', [hash]);
          if (tx) {
            const receipt = await rpcOne(url, 'eth_getTransactionReceipt', [hash]).catch(() => null);
            if (receipt || !tx.blockNumber) return done({ tx, receipt, rpc: url });
            soft = soft || { tx, receipt, rpc: url };
          } else nulls++;
        } catch {}
      }
      if (--pending === 0) done(soft || (nulls >= 1 ? { notFound: true } : { unavailable: true }));
    });
    setTimeout(() => done(soft || (nulls >= 1 ? { notFound: true } : { unavailable: true })), 6000);
  });
}

const SELECTORS = {
  a9059cbb: 'transfer(address,uint256)', '23b872dd': 'transferFrom(address,address,uint256)', '095ea7b3': 'approve(address,uint256)',
  '42842e0e': 'safeTransferFrom(address,address,uint256)', b88d4fde: 'safeTransferFrom(address,address,uint256,bytes)',
  '38ed1739': 'swapExactTokensForTokens(...)', '7ff36ab5': 'swapExactETHForTokens(...)', '18cbafe5': 'swapExactTokensForETH(...)',
  '3593564c': 'execute(bytes,bytes[],uint256) [Uniswap Universal Router]', ac9650d8: 'multicall(bytes[])', '5ae401dc': 'multicall(uint256,bytes[])',
  '40c10f19': 'mint(address,uint256)', a0712d68: 'mint(uint256)', '1249c58b': 'mint()', d0e30db0: 'deposit()', '2e1a7d4d': 'withdraw(uint256)',
  '2e95b6c8': 'unoswap(...)', '12aa3caf': 'swap(...) [1inch router]', '5c11d795': 'swapExactTokensForTokensSupportingFeeOnTransferTokens(...)',
  e8e33700: 'addLiquidity(...)', f305d719: 'addLiquidityETH(...)', '3ccfd60b': 'withdraw()', '4e71d92d': 'claim()', '1e83409a': 'claim(address)', '6a761202': 'execTransaction(...) [Safe]'
};
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

const hexN = h => (h ? BigInt(h) : 0n);
function fmtUnits(v, dec, max = 18) {
  const neg = v < 0n; let n = neg ? -v : v;
  const base = 10n ** BigInt(dec);
  const whole = n / base; let frac = (n % base).toString().padStart(dec, '0').replace(/0+$/, '');
  if (frac.length > max) frac = frac.slice(0, max);
  return `${neg ? '-' : ''}${whole.toLocaleString('en-US')}${frac ? '.' + frac : ''}`;
}
const addrOf = t => '0x' + String(t).slice(-40);

async function tokenMeta(rpc, addr) {
  try {
    const [sym, dec] = await rpcBatch(rpc, [['eth_call', [{ to: addr, data: '0x95d89b41' }, 'latest']], ['eth_call', [{ to: addr, data: '0x313ce567' }, 'latest']]], 2500);
    let symbol = null;
    if (sym && sym.length >= 130) {
      const len = parseInt(sym.slice(66, 130), 16);
      symbol = Buffer.from(sym.slice(130, 130 + len * 2), 'hex').toString('utf8').replace(/[^\x20-\x7e]/g, '');
    } else if (sym && sym.length === 66) symbol = Buffer.from(sym.slice(2), 'hex').toString('utf8').replace(/\0+/g, '').replace(/[^\x20-\x7e]/g, '');
    const decimals = dec && dec !== '0x' ? parseInt(dec, 16) : 18;
    return { symbol: symbol || null, decimals: Number.isFinite(decimals) && decimals <= 36 ? decimals : 18 };
  } catch { return { symbol: null, decimals: 18 }; }
}

async function fourByte(sel) {
  try {
    const r = await fetch(`https://www.4byte.directory/api/v1/signatures/?hex_signature=0x${sel}`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return null;
    const j = await r.json();
    const best = (j.results || []).sort((a, b) => a.id - b.id)[0];
    return best?.text_signature || null;
  } catch { return null; }
}

function result(extra, text, verdict, conf, hash, chain) {
  return {
    ok: true,
    tx_hash: hash ?? null,
    chain: chain ?? null,
    verdict,
    summary: text,
    explanation: text,
    reason: text,
    answer: text,
    results: [text],
    confidence: conf,
    as_of: new Date().toISOString(),
    ...extra
  };
}

export async function answerOnchainTx(params = {}, baseFn = null) {
  const q = [params.question, params.query, params.prompt, params.text].filter(Boolean).map(String).join(' ').trim();
  const rawHashParam = String(params.tx_hash || params.tx || params.hash || params.signature || '').trim();
  const evm64 = (rawHashParam.match(/^0x[a-fA-F0-9]{64}$/) || q.match(/0x[a-fA-F0-9]{64}(?![a-fA-F0-9])/) || [])[0] || '';
  const looksSolana = !evm64 && /\b[1-9A-HJ-NP-Za-km-z]{64,90}\b/.test(rawHashParam || q) && !/0x/i.test(rawHashParam);

  if (!evm64) {
    if (looksSolana && baseFn) return baseFn(params);
    if (/\b(?:solana|devnet)\b/i.test(`${params.chain || ''} ${q}`) && baseFn) return baseFn(params);
    // 0x... of the wrong length
    const odd = [rawHashParam, ...(q.match(/0x[a-fA-F0-9]{8,}/g) || [])].find(x => /^0x[a-fA-F0-9]{8,}$/.test(x) && x.length !== 66 && x.length !== 42);
    if (odd) {
      const n = odd.length - 2;
      const t = `That is not a valid transaction hash. A transaction hash is 32 bytes, written as 0x followed by exactly 64 hexadecimal characters (66 characters in total), and ${odd.slice(0, 12)}... has ${n}. Because the hash is malformed, no transaction can be looked up and it cannot be said whether it succeeded or reverted. Send the full 64-character hash and the chain.`;
      return result({ status: 'error', valid_hash: false, hash_length_hex: n }, t, 'Invalid hash', 0.99, odd, null);
    }
    if (baseFn && /0x[a-fA-F0-9]{40}\b/.test(`${rawHashParam} ${q}`)) return baseFn(params);
    const t = `No transaction hash was supplied, so nothing can be looked up. A transaction lookup needs the 32-byte transaction hash (0x followed by 64 hexadecimal characters) and the chain it is on. "${q.slice(0, 120) || 'the request'}" names a protocol or deployment, not a transaction; give the hash of the deployment (or other) transaction and it will be checked for status, block, sender, recipient, value and gas.`;
    return result({ status: 'error', valid_hash: false }, t, 'Hash required', 0.9, null, null);
  }

  const hash = evm64.toLowerCase();
  const textChain = chainFromText(q);
  const paramChain = chainFromParam(params.chain);
  const order = [];
  const noChain = !textChain && !paramChain;
  for (const c of [textChain, paramChain, ...(noChain ? ['ethereum', 'sepolia', 'base', 'polygon', 'arbitrum', 'optimism', 'base-sepolia', 'bsc'] : [])]) if (c && !order.includes(c) && RPC[c]) order.push(c);
  // When the text names a testnet/L2 and the param is the generic sepolia, the L2 sibling is also tried
  if (paramChain === 'sepolia' && textChain && textChain !== 'sepolia') { /* already ordered */ }

  let found = null;
  let foundChain = null;
  let unavailable = 0;
  const tried = [];
  // Try the first two candidate chains concurrently, the rest only if still missing
  const first = noChain ? 5 : 2;
  const batches = [order.slice(0, first), order.slice(first)];
  for (const b of batches) {
    if (!b.length || found) continue;
    const rs = await Promise.all(b.map(c => fetchTx(c, hash).then(r => ({ c, r }))));
    for (const { c, r } of rs) {
      tried.push(c);
      if (r.unavailable) unavailable++;
    }
    // prefer chain order priority
    for (const c of b) {
      const hit = rs.find(x => x.c === c && x.r.tx);
      if (hit) { found = hit.r; foundChain = c; break; }
    }
  }

  const names = tried.map(c => META[c]?.name || c);
  if (!found) {
    const t = unavailable === tried.length && tried.length
      ? `Could not reach a public RPC node for ${names.join(' or ')} to look up ${hash}; the status is unknown, not confirmed missing. Try again shortly.`
      : `Transaction ${hash} was not found on ${names.join(' or ')}. It does not exist on ${names.length > 1 ? 'those chains' : 'that chain'} at the public RPC nodes checked, or it is on a different network${textChain || paramChain ? '' : ' (no chain was named)'}. Name the chain it was sent on to search there.`;
    return result({ status: unavailable === tried.length ? 'unavailable' : 'not_found', found: false, chain_tried: tried }, t, unavailable === tried.length ? 'RPC unavailable' : 'Not found', unavailable === tried.length ? 0.2 : 0.85, hash, textChain || paramChain || order[0]);
  }

  const { tx, receipt, rpc } = found;
  const meta = META[foundChain];
  const sym = meta.sym;
  const blockNum = tx.blockNumber ? parseInt(tx.blockNumber, 16) : null;
  const value = hexN(tx.value);
  const input = String(tx.input || '0x');
  const sel = input.length >= 10 ? input.slice(2, 10).toLowerCase() : null;
  const logs = receipt?.logs || [];
  const erc20 = logs.filter(l => l.topics?.[0] === TRANSFER_TOPIC && l.topics.length === 3);
  const nft = logs.filter(l => l.topics?.[0] === TRANSFER_TOPIC && l.topics.length === 4);

  let ts = null; let tip = null;
  try {
    const calls = [['eth_blockNumber', []]];
    if (blockNum != null) calls.push(['eth_getBlockByNumber', [tx.blockNumber, false]]);
    const [t, blk] = await rpcBatch(rpc, calls, 2500);
    tip = t ? parseInt(t, 16) : null;
    if (blk?.timestamp) ts = new Date(parseInt(blk.timestamp, 16) * 1000).toISOString();
  } catch {}

  const status = receipt ? (receipt.status === '0x1' ? 'success' : receipt.status === '0x0' ? 'reverted' : 'success') : 'pending';
  const gasUsed = receipt ? hexN(receipt.gasUsed) : null;
  const gasLimit = hexN(tx.gas);
  const effPrice = receipt?.effectiveGasPrice ? hexN(receipt.effectiveGasPrice) : hexN(tx.gasPrice);
  const fee = gasUsed != null ? gasUsed * effPrice : null;
  const gwei = effPrice ? fmtUnits(effPrice, 9, 4) : null;

  // Classify
  let kind; let kindText; let methodSig = null;
  if (!tx.to) { kind = 'contract_creation'; kindText = `a contract deployment${receipt?.contractAddress ? ` that created ${receipt.contractAddress}` : ''}`; }
  else if (input === '0x' || input.length <= 2) { kind = 'native_transfer'; kindText = `a plain ${sym} transfer (no call data)`; }
  else {
    methodSig = SELECTORS[sel] || (await fourByte(sel));
    const named = methodSig ? `${methodSig.replace(/\(.*$/s, '')}(...)${/Uniswap Universal Router/.test(methodSig) ? ' on the Uniswap Universal Router' : ''}${/\[Safe\]/.test(methodSig) ? ' on a Safe wallet' : ''}` : null;
    const tokenLogs = erc20.length || nft.length;
    if (tokenLogs && (sel === 'a9059cbb' || sel === '23b872dd' || sel === '42842e0e' || sel === 'b88d4fde')) { kind = 'token_transfer'; kindText = `a token transfer${named ? ` (${named})` : ''}, not a generic contract call`; }
    else { kind = tokenLogs ? 'contract_call_with_token_transfers' : 'contract_call'; kindText = `a contract call, not a plain token transfer${named ? `: ${named}` : ` (method selector 0x${sel})`}${tokenLogs ? ' that moved tokens' : ''}`; }
  }

  // Token transfer details (first three ERC-20 transfers)
  const tokenLines = [];
  const tokenInfo = [];
  const metaCache = {};
  for (const l of erc20.slice(0, 3)) {
    if (!metaCache[l.address]) metaCache[l.address] = await tokenMeta(rpc, l.address);
    const m = metaCache[l.address];
    const amt = hexN(l.data);
    const line = `${fmtUnits(amt, m.decimals)} ${m.symbol || 'tokens'} from ${addrOf(l.topics[1])} to ${addrOf(l.topics[2])} (token contract ${l.address})`;
    tokenLines.push(line);
    tokenInfo.push({ token: l.address, symbol: m.symbol, decimals: m.decimals, from: addrOf(l.topics[1]), to: addrOf(l.topics[2]), amount_raw: amt.toString(), amount: fmtUnits(amt, m.decimals) });
  }
  const valueStr = `${fmtUnits(value, 18)} ${sym}`;
  const feeStr = fee != null ? `${fmtUnits(fee, 18)} ${sym}` : null;

  const parts = [];
  const where = meta.name;
  if (status === 'pending') parts.push(`Transaction ${hash} is known on ${where} but has no receipt yet, so it is pending and has neither succeeded nor reverted.`);
  else parts.push(`Transaction ${hash} ${status === 'success' ? 'succeeded (receipt status 1)' : 'reverted (receipt status 0, execution failed)'} on ${where}, included in block ${blockNum?.toLocaleString('en-US')}${ts ? ` at ${ts}` : ''}.`);
  parts.push(`Sender ${tx.from}, recipient ${tx.to || '(contract creation)'}, value ${valueStr}.`);
  if (gasUsed != null) parts.push(`Gas used ${gasUsed.toLocaleString('en-US')} of ${gasLimit.toLocaleString('en-US')} limit${gwei ? ` at ${gwei} gwei` : ''}, so the fee was ${feeStr}.`);
  parts.push(`Type: ${kindText}.`);
  if (tokenLines.length) parts.push(`ERC-20 transfer${tokenLines.length > 1 ? 's' : ''} in the receipt: ${tokenLines.join('; ')}.`);
  if (nft.length) parts.push(`${nft.length} ERC-721 transfer log${nft.length > 1 ? 's' : ''} in the receipt.`);
  if (tip != null && blockNum != null) parts.push(`${(tip - blockNum + 1).toLocaleString('en-US')} confirmations.`);
  if (foundChain !== paramChain && paramChain && foundChain === textChain) parts.push(`The question names ${where}, so that chain was used instead of the "${params.chain}" parameter.`);
  parts.push(`Explorer: ${meta.ex}${hash}`);

  const verdict = status === 'success' ? 'Succeeded' : status === 'reverted' ? 'Reverted' : 'Pending';
  const text = parts.join(' ');
  return result({
    status: status === 'success' ? 'confirmed' : status,
    found: true,
    chain: foundChain,
    chain_name: where,
    chain_id: meta.id,
    block_number: blockNum,
    block_hash: tx.blockHash || null,
    block_time: ts,
    from: tx.from,
    to: tx.to || null,
    value_wei: value.toString(),
    value_eth: Number(fmtUnits(value, 18, 18).replace(/,/g, '')),
    value_native: valueStr,
    gas_used: gasUsed != null ? Number(gasUsed) : null,
    gas_limit: Number(gasLimit),
    effective_gas_price_gwei: gwei,
    fee_native: feeStr,
    fee_wei: fee != null ? fee.toString() : null,
    transaction_kind: kind,
    method_selector: sel ? `0x${sel}` : null,
    method_signature: methodSig,
    token_transfers: tokenInfo,
    confirmations: tip != null && blockNum != null ? tip - blockNum + 1 : null,
    explorer_url: `${meta.ex}${hash}`
  }, text, verdict, 1, hash, foundChain);
}
