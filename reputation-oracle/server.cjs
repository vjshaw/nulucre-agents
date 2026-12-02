const fs = require('fs');
const express = require('express');
const axios = require('axios');
const app = express();
app.use(express.json());

// FREE TEST ENDPOINT - no payment required
// Snapshot logger for validation cohort

const SNAPSHOT_LOG = '/root/agents/reputation-oracle/score-snapshots.ndjson';
function logSnapshot(chain, wallet, result) {
  try {
    const entry = JSON.stringify({
      ts: new Date().toISOString(),
      chain,
      wallet,
      score: result.score,
      status: result.status,
      signals: result.breakdown || null
    }) + '\n';
    fs.appendFileSync(SNAPSHOT_LOG, entry);
  } catch (e) { /* non-fatal */ }
}

const PORT = process.env.PORT_ORACLE || 3001;
const WALLET = process.env.WALLET_ADDRESS || '0xYourWallet';
function gate(price) {
  return async (req, res, next) => {
    if (!req.headers['x-payment']) {
      return res.status(402).json({
        error: 'Payment Required',
        x402Version: 1,
        accepts: [{
          scheme: 'exact',
          network: 'eip155:8453',
          maxAmountRequired: (parseFloat(price) * 1e6).toString(),
          resource: req.path,
          description: `Reputation Query - $${price} USDC`,
          payTo: WALLET,
          maxTimeoutSeconds: 300,
          asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
          extra: { name: 'USD Coin', symbol: 'USDC', decimals: 6, version: '2' }
        },
        {
          scheme: 'exact',
          network: 'stellar:pubnet',
          maxAmountRequired: (parseFloat(price) * 1e7).toString(),
          resource: req.path,
          description: `Reputation Query - $${price} USDC on Stellar`,
          payTo: process.env.STELLAR_ADDRESS,
          maxTimeoutSeconds: 300,
          asset: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
          outputSchema: {
            input: { type: 'object', properties: { wallet: { type: 'string', description: 'EVM wallet address (0x...)' } }, required: ['wallet'] },
            output: { type: 'object', properties: { score: { type: 'number' }, status: { type: 'string' }, breakdown: { type: 'object' }, chains: { type: 'array' }, proof: { type: 'object' } } }
          }
        },
        {
          scheme: 'exact',
          network: 'stellar:pubnet',
          maxAmountRequired: (parseFloat(price) * 1e7).toString(),
          resource: req.path,
          description: 'Reputation Query - pay in EURC (Euro) on Stellar',
          payTo: process.env.STELLAR_ADDRESS,
          maxTimeoutSeconds: 300,
          asset: 'EURC-GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2'
        },
        {
          scheme: 'exact',
          network: 'stellar:pubnet',
          maxAmountRequired: (parseFloat(price) * 1e7).toString(),
          resource: req.path,
          description: 'Reputation Query - pay in MXNT (Mexican Peso) on Stellar',
          payTo: process.env.STELLAR_ADDRESS,
          maxTimeoutSeconds: 300,
          asset: 'MXNT-GBUMQHWIQELILQEQ5YEEHUFR6SRLBNRKWHJ3JX7JBRFONG24FWUDG627'
        },
        {
          scheme: 'exact',
          network: 'stellar:pubnet',
          maxAmountRequired: (parseFloat(price) * 1e7).toString(),
          resource: req.path,
          description: 'Reputation Query - pay in NGNT (Nigerian Naira) on Stellar',
          payTo: process.env.STELLAR_ADDRESS,
          maxTimeoutSeconds: 300,
          asset: 'NGNT-GAWODAROMJ33V5YDFY3NPYTHVYQG7MJXVJ2ND3AOGIHYRWINES6ACCPD'
        },
        {
          scheme: 'exact',
          network: 'stellar:pubnet',
          maxAmountRequired: (parseFloat(price) * 1e7).toString(),
          resource: req.path,
          description: 'Reputation Query - pay in ARST (Argentine Peso) on Stellar',
          payTo: process.env.STELLAR_ADDRESS,
          maxTimeoutSeconds: 300,
          asset: 'ARST-GAUC3UVRJXFTJ24C4RKDQ7LLVAT3WTKEBTA3OVX3GCTVPRUICOVKER47'
        },
        {
          scheme: 'exact',
          network: 'stellar:pubnet',
          maxAmountRequired: (parseFloat(price) * 1e7).toString(),
          resource: req.path,
          description: 'Reputation Query - pay in BRL (Brazilian Real) on Stellar',
          payTo: process.env.STELLAR_ADDRESS,
          maxTimeoutSeconds: 300,
          asset: 'BRL-GA3S5IFYIK4YJMEGJ5MIKRL3GNRBIN5OOAYUZNFQIEPMVBKWZP55E4QS'
        }]
      });
    }
    next();
  };
}
async function getScore(wallet) {
  const key = process.env.ETHERSCAN_API_KEY;
  const url = `https://api.etherscan.io/v2/api?chainid=1&module=account&action=txlist&address=${wallet}&startblock=0&endblock=99999999&sort=asc&apikey=${key}`;
  const r = await axios.get(url);
  const list = Array.isArray(r.data.result) ? r.data.result : [];
  const txCount = list.length;
  let ageInDays = 0;
  if (txCount > 0 && list[0]?.timeStamp) {
    ageInDays = (Date.now() - parseInt(list[0].timeStamp) * 1000) / 86400000;
  }
  const ageScore = Math.min(ageInDays / 365 * 30, 30);
  const txScore = Math.min(Math.log10(txCount + 1) * 10, 40);
  const score = Math.max(0, Math.min(100, Math.round(ageScore + txScore)));
  const status = score>=80?'TRUSTED':score>=60?'VERIFIED':score>=40?'CAUTION':score>=20?'RISKY':'BLACKLISTED';
  return { wallet, score, status, breakdown: { walletAge: { score: Math.round(ageScore), raw: Math.round(ageInDays) + ' days' }, txVolume: { score: Math.round(txScore), raw: txCount + ' txs' } }, timestamp: new Date().toISOString() };
}
// Rate limiter: 10 free calls per IP per day
const freeTierCounts = new Map();
setInterval(() => freeTierCounts.clear(), 24 * 60 * 60 * 1000);

function freeTier(req, res, next) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  const count = freeTierCounts.get(ip) || 0;
  if (count >= 10) {
    return res.status(429).json({
      error: 'Free tier limit reached',
      message: '10 free calls per IP per day. Add a payment token to continue.',
      docs: 'https://agents.nulucre.com/methodology'
    });
  }
  freeTierCounts.set(ip, count + 1);
  next();
}
app.get('/reputation/', (req, res) => res.json({ service: 'Reputation Oracle', usage: 'GET /reputation/{wallet}', price: '$0.001 USDC', methodology: 'https://agents.nulucre.com/methodology', chains: ['evm-81+', 'stellar:pubnet', 'xrpl:mainnet', 'solana:mainnet'] }));
app.get('/health', (req, res) => res.json({ status: 'online', service: 'Reputation Oracle' }));

// x402 discovery endpoints
app.get('/.well-known/x402', (req, res) => {
  res.json({
    x402Version: 1,
    openapi: 'https://agents.nulucre.com/openapi.json',
    endpoints: [
      { path: '/reputation/stellar/:gAddress', method: 'GET', price: '$0.001', networks: ['eip155:8453', 'stellar:pubnet'], example: { path: { gAddress: 'GDMTVHLWJTHSUDMZVVMXXH6VJHA4ZKJ5HXRP25FHQZFPXKJDGNZ4KTT' } } },
      { path: '/reputation/stellar/signed/:gAddress', method: 'GET', price: '$0.01', networks: ['eip155:8453', 'stellar:pubnet'], example: { path: { gAddress: 'GDMTVHLWJTHSUDMZVVMXXH6VJHA4ZKJ5HXRP25FHQZFPXKJDGNZ4KTT' } } },
      { path: '/reputation/:wallet', method: 'GET', price: '$0.001', networks: ['eip155:8453', 'stellar:pubnet'] },
      { path: '/reputation/signed/:wallet', method: 'GET', price: '$0.01', networks: ['eip155:8453', 'stellar:pubnet'] },
      { path: '/reputation/xrpl/:rAddress', method: 'GET', price: '$0.001', networks: ['eip155:8453', 'stellar:pubnet'] },
      { path: '/reputation/solana/:address', method: 'GET', price: '$0.001', networks: ['eip155:8453', 'stellar:pubnet'] }
    ]
  });
});

app.get('/openapi.json', (req, res) => {
  res.json({
    openapi: '3.1.0',
    info: {
      title: 'Nulucre Wallet Reputation Oracle',
      version: '1.1.1',
      description: 'On-chain wallet trust scores via x402 micropayments for Stellar, EVM, XRPL, and Solana addresses.',
      contact: { email: 'contact@nulucre.com', url: 'https://nulucre.com' }
    },
    servers: [{ url: 'https://agents.nulucre.com', description: 'Production' }],
    paths: {
      '/reputation/stellar/{gAddress}': {
        get: {
          summary: 'Stellar wallet reputation score',
          description: 'Returns 0-100 trust score, transaction history, and behavioral signals for a Stellar address.',
          security: [],
          'x-payment-info': { price: { mode: 'fixed', currency: 'USD', amount: '0.001' }, protocols: [{ x402: {} }] },
          parameters: [{ name: 'gAddress', in: 'path', required: true, schema: { type: 'string' }, description: 'Stellar G-address. Example: GDMTVHLWJTHSUDMZVVMXXH6VJHA4ZKJ5HXRP25FHQZFPXKJDGNZ4KTT', example: 'GDMTVHLWJTHSUDMZVVMXXH6VJHA4ZKJ5HXRP25FHQZFPXKJDGNZ4KTT' }],
          responses: {
            '200': { description: 'Reputation score returned' },
            '402': { description: 'Payment required via x402' }
          }
        }
      },
      '/reputation/stellar/signed/{gAddress}': {
        get: {
          summary: 'Stellar wallet signed reputation score',
          description: 'Returns ECDSA-P256 signed trust score for Stellar address.',
          security: [],
          'x-payment-info': { price: { mode: 'fixed', currency: 'USD', amount: '0.01' }, protocols: [{ x402: {} }] },
          parameters: [{ name: 'gAddress', in: 'path', required: true, schema: { type: 'string' }, description: 'Stellar G-address. Example: GDMTVHLWJTHSUDMZVVMXXH6VJHA4ZKJ5HXRP25FHQZFPXKJDGNZ4KTT', example: 'GDMTVHLWJTHSUDMZVVMXXH6VJHA4ZKJ5HXRP25FHQZFPXKJDGNZ4KTT' }],
          responses: {
            '200': { description: 'Signed score returned' },
            '402': { description: 'Payment required via x402' }
          }
        }
      },
      '/reputation/{wallet}': {
        get: {
          summary: 'EVM wallet reputation score',
          description: 'Returns 0-100 trust score for an EVM wallet address across 81+ chains.',
          security: [],
          'x-payment-info': { price: { mode: 'fixed', currency: 'USD', amount: '0.001' }, protocols: [{ x402: {} }] },
          parameters: [{ name: 'wallet', in: 'path', required: true, schema: { type: 'string' }, description: 'EVM wallet address. Example: 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' }],
          responses: {
            '200': { description: 'Reputation score returned' },
            '402': { description: 'Payment required via x402' }
          }
        }
      },
      '/reputation/xrpl/{rAddress}': {
        get: {
          summary: 'XRPL wallet reputation score',
          description: 'Returns 0-100 trust score for an XRPL r-address.',
          security: [],
          'x-payment-info': { price: { mode: 'fixed', currency: 'USD', amount: '0.001' }, protocols: [{ x402: {} }] },
          parameters: [{ name: 'rAddress', in: 'path', required: true, schema: { type: 'string' }, description: 'XRPL r-address. Example: rN7n3473SaZBCG4dFL83w7PB5fZBNATGCY' }],
          responses: {
            '200': { description: 'Reputation score returned' },
            '402': { description: 'Payment required via x402' }
          }
        }
      },
      '/reputation/solana/{address}': {
        get: {
          summary: 'Solana wallet reputation score',
          description: 'Returns 0-100 trust score for a Solana wallet address.',
          security: [],
          'x-payment-info': { price: { mode: 'fixed', currency: 'USD', amount: '0.001' }, protocols: [{ x402: {} }] },
          parameters: [{ name: 'address', in: 'path', required: true, schema: { type: 'string' }, description: 'Solana wallet address. Example: 9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM' }],
          responses: {
            '200': { description: 'Reputation score returned' },
            '402': { description: 'Payment required via x402' }
          }
        }
      },
      '/health': {
        get: {
          summary: 'Health check',
          description: 'Free health check endpoint.',
          security: [],
          responses: { '200': { description: 'Service online' } }
        }
      }
    }
  });
});
app.get('/reputation/:wallet', freeTier, async (req, res) => {
  const { wallet } = req.params;
  if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) return res.status(400).json({ error: 'Invalid wallet' });
  try {
    const result = await getFullScoreV3(wallet);
    logSnapshot('evm', wallet, result);
    res.json(result);
  }
  catch (err) { res.status(500).json({ error: err.message }); }
});
app.get('/methodology', (req, res) => {
  try {
    const html = fs.readFileSync('/root/agents/reputation-oracle/methodology.html', 'utf8');
    res.setHeader('Content-Type', 'text/html');
    res.send(html);
  } catch (e) {
    res.status(500).json({ error: 'Methodology page unavailable' });
  }
});

// ============================================
// XRPL NATIVE WALLET SCORING
// ============================================

async function fetchXrplData(rAddress) {
  try {
    const XRPL_NODE = 'https://xrplcluster.com';
    const [accountRes, txRes, offersRes, linesRes] = await Promise.allSettled([
      axios.post(XRPL_NODE, { method: 'account_info', params: [{ account: rAddress, ledger_index: 'current' }] }, { timeout: 10000 }),
      axios.post(XRPL_NODE, { method: 'account_tx', params: [{ account: rAddress, limit: 200 }] }, { timeout: 10000 }),
      axios.post(XRPL_NODE, { method: 'account_offers', params: [{ account: rAddress, limit: 50 }] }, { timeout: 10000 }),
      axios.post(XRPL_NODE, { method: 'account_lines', params: [{ account: rAddress, limit: 50 }] }, { timeout: 10000 })
    ]);
    const account = accountRes.status === 'fulfilled' ? accountRes.value.data?.result?.account_data : null;
    if (!account) return null;
    const txs = txRes.status === 'fulfilled' ? txRes.value.data?.result?.transactions || [] : [];
    const offers = offersRes.status === 'fulfilled' ? offersRes.value.data?.result?.offers || [] : [];
    const lines = linesRes.status === 'fulfilled' ? linesRes.value.data?.result?.lines || [] : [];
    const balance = parseFloat(account.Balance || '0') / 1000000;
    const ownerCount = account.OwnerCount || 0;
    const txCount = txs.length;
    const offerCount = offers.length;
    const trustlineCount = lines.length;
    const assetCount = lines.length;
    const payments = txs.filter(t => t.tx?.TransactionType === 'Payment').length;
    const spamTxs = txs.filter(t => { const amt = t.tx?.Amount; return typeof amt === 'string' && parseInt(amt) < 1000; }).length;
    const spamRatio = txCount > 0 ? spamTxs / txCount : 0;
    const firstTx = txs.length > 0 ? txs[txs.length - 1] : null;
    const firstLedger = firstTx?.tx?.date || null;
    const RIPPLE_EPOCH = 946684800;
    const firstTimestamp = firstLedger ? new Date((firstLedger + RIPPLE_EPOCH) * 1000) : new Date();
    const ageInDays = Math.floor((Date.now() - firstTimestamp.getTime()) / (1000 * 60 * 60 * 24));
    return { ageInDays, txCount, balance, ownerCount, offerCount, trustlineCount, assetCount, payments, spamRatio };
  } catch { return null; }
}

async function getXrplScore(rAddress) {
  if (!rAddress || !rAddress.startsWith('r') || rAddress.length < 25 || rAddress.length > 35) {
    throw new Error('Invalid XRPL address — must start with r and be 25-35 characters');
  }
  // Sanctions first — sanctioned thin wallets must return BLACKLISTED, not INSUFFICIENT_DATA
  const sanctionsResult = await checkStellarSanctions(rAddress);
  if (sanctionsResult.sanctioned) {
    return { wallet: rAddress, score: 0, status: 'BLACKLISTED', message: 'Address matches sanctions list', sanctionsCheck: { matches: sanctionsResult.matches, source: sanctionsResult.source }, timestamp: new Date().toISOString() };
  }
  const data = await fetchXrplData(rAddress);
  if (!data) throw new Error('Unable to fetch XRPL account data — account may not exist');
  if (data.txCount < 3) return { wallet: rAddress, score: null, status: 'INSUFFICIENT_DATA', message: 'Too few transactions to score reliably', reason: 'transaction_count_below_threshold', threshold: 3, actual: data.txCount, timestamp: new Date().toISOString() };
  const ageScore = Math.min(data.ageInDays / 365 * 25, 25);
  const txScore = Math.min(Math.log10(data.txCount + 1) * 8, 20);
  const assetScore = Math.min(data.assetCount * 4, 15);
  const dexScore = Math.min(data.offerCount * 2, 10);
  const trustScore = Math.min((data.trustlineCount * 2) + (data.balance > 10 ? 5 : 0) + (data.ownerCount > 0 ? 3 : 0), 10);
  const paymentScore = Math.min(Math.log10(data.payments + 1) * 6, 10);
  const spamPenalty = Math.min(Math.round(data.spamRatio * 10), 5);
  const rawScore = ageScore + txScore + assetScore + dexScore + trustScore + paymentScore - spamPenalty;
  const finalScore = Math.max(0, Math.min(100, Math.round(rawScore)));
  const status = finalScore >= 80 ? 'TRUSTED' : finalScore >= 60 ? 'VERIFIED' : finalScore >= 40 ? 'CAUTION' : finalScore >= 20 ? 'RISKY' : 'BLACKLISTED';
  return {
    wallet: rAddress,
    network: 'xrpl:mainnet',
    score: finalScore,
    status,
    breakdown: {
      accountAge: { score: Math.round(ageScore), raw: data.ageInDays + ' days' },
      txVolume: { score: Math.round(txScore), raw: data.txCount + ' transactions' },
      assetDiversity: { score: Math.round(assetScore), raw: data.assetCount + ' trustlines' },
      dexParticipation: { score: Math.round(dexScore), raw: data.offerCount + ' open DEX offers' },
      networkTrust: { score: Math.round(trustScore), raw: data.trustlineCount + ' trustlines, ' + data.balance.toFixed(2) + ' XRP balance' },
      paymentActivity: { score: Math.round(paymentScore), raw: data.payments + ' payments' },
      spamPenalty: { score: -spamPenalty, raw: Math.round(data.spamRatio * 100) + '% spam ratio' },
      sanctionsCheck: { score: 0, raw: sanctionsResult.status, source: sanctionsResult.source }
    },
    chains: ['xrpl:mainnet'],
    dataSource: 'XRPL Ledger API (xrplcluster.com) + OFAC Sanctions Screening',
    timestamp: new Date().toISOString()
  };
}

// XRPL REPUTATION ENDPOINT
app.get('/reputation/xrpl/:rAddress', gate('0.001'), async (req, res) => {
  try {
    const { rAddress } = req.params;
    const score = await getXrplScore(rAddress);
    logSnapshot('xrpl', rAddress, score);
    res.json(score);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// XRPL SIGNED REPUTATION ENDPOINT
app.get('/reputation/xrpl/signed/:rAddress', gate('0.01'), async (req, res) => {
  try {
    const { rAddress } = req.params;
    const score = await getXrplScore(rAddress);
    const crypto = require('crypto');
    const privateKey = fs.readFileSync(process.env.NULUCRE_PRIVATE_KEY_PATH || '/root/agents/nulucre-private.pem', 'utf8');
    const payload = { wallet: score.wallet, network: score.network, score: score.score, status: score.status, timestamp: score.timestamp };
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64');
    const sign = crypto.createSign('SHA256');
    sign.update(payloadB64);
    const signature = sign.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' }, 'base64');
    logSnapshot('xrpl-signed', rAddress, score);
    res.json({ ...score, proof: { signature, algorithm: 'ECDSA-P256', signedBy: 'nulucre.com', verifyAt: 'https://nulucre.com/.well-known/jwks.json', payload: payloadB64 } });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ============================================
// SOLANA NATIVE WALLET SCORING
// ============================================

async function fetchSolanaData(address) {
  try {
    const RPC = 'https://api.mainnet-beta.solana.com';
    const post = (method, params) => axios.post(RPC, { jsonrpc: '2.0', id: 1, method, params }, { timeout: 10000 });
    const [accountRes, sigRes, tokenRes] = await Promise.allSettled([
      post('getAccountInfo', [address, { encoding: 'jsonParsed' }]),
      post('getSignaturesForAddress', [address, { limit: 200 }]),
      post('getTokenAccountsByOwner', [address, { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' }, { encoding: 'jsonParsed' }])
    ]);
    const account = accountRes.status === 'fulfilled' ? accountRes.value.data?.result?.value : null;
    if (!account) return null;
    const sigs = sigRes.status === 'fulfilled' ? sigRes.value.data?.result || [] : [];
    const tokens = tokenRes.status === 'fulfilled' ? tokenRes.value.data?.result?.value || [] : [];
    const lamports = account.lamports || 0;
    const solBalance = lamports / 1e9;
    const txCount = sigs.length;
    const tokenCount = tokens.length;
    const executable = account.executable || false;
    const errorTxs = sigs.filter(s => s.err !== null).length;
    const errorRatio = txCount > 0 ? errorTxs / txCount : 0;
    const timestamps = sigs.filter(s => s.blockTime).map(s => s.blockTime);
    const oldestTs = timestamps.length > 0 ? Math.min(...timestamps) : Date.now() / 1000;
    const ageInDays = Math.floor((Date.now() / 1000 - oldestTs) / 86400);
    const recentSigs = sigs.filter(s => s.blockTime && s.blockTime > (Date.now() / 1000 - 30 * 86400));
    const recentActivity = recentSigs.length;
    return { solBalance, txCount, tokenCount, executable, errorRatio, ageInDays, recentActivity };
  } catch { return null; }
}

async function getSolanaScore(address) {
  if (!address || address.length < 32 || address.length > 44) {
    throw new Error('Invalid Solana address — must be 32-44 characters (base58)');
  }
  // Sanctions first — sanctioned thin wallets must return BLACKLISTED, not INSUFFICIENT_DATA
  const sanctionsResult = await checkStellarSanctions(address);
  if (sanctionsResult.sanctioned) {
    return { wallet: address, score: 0, status: 'BLACKLISTED', message: 'Address matches sanctions list', sanctionsCheck: { matches: sanctionsResult.matches, source: sanctionsResult.source }, timestamp: new Date().toISOString() };
  }
  const data = await fetchSolanaData(address);
  if (!data) throw new Error('Unable to fetch Solana account data — account may not exist');
  if (data.txCount < 5) return { wallet: address, score: null, status: 'INSUFFICIENT_DATA', message: 'Too few transactions to score reliably', reason: 'transaction_count_below_threshold', threshold: 5, actual: data.txCount, timestamp: new Date().toISOString() };
  const ageScore = Math.min(data.ageInDays / 365 * 25, 25);
  const txScore = Math.min(Math.log10(data.txCount + 1) * 8, 20);
  const balanceScore = Math.min(Math.log10(data.solBalance + 1) * 8, 15);
  const tokenScore = Math.min(data.tokenCount * 2, 10);
  const activityScore = Math.min(data.recentActivity * 0.5, 10);
  const executableBonus = data.executable ? 5 : 0;
  const errorPenalty = Math.min(Math.round(data.errorRatio * 15), 15);
  const rawScore = ageScore + txScore + balanceScore + tokenScore + activityScore + executableBonus - errorPenalty;
  const finalScore = Math.max(0, Math.min(100, Math.round(rawScore)));
  const status = finalScore >= 80 ? 'TRUSTED' : finalScore >= 60 ? 'VERIFIED' : finalScore >= 40 ? 'CAUTION' : finalScore >= 20 ? 'RISKY' : 'BLACKLISTED';
  return {
    wallet: address,
    network: 'solana:mainnet',
    score: finalScore,
    status,
    breakdown: {
      accountAge: { score: Math.round(ageScore), raw: data.ageInDays + ' days' },
      txVolume: { score: Math.round(txScore), raw: data.txCount + ' transactions' },
      solBalance: { score: Math.round(balanceScore), raw: data.solBalance.toFixed(4) + ' SOL' },
      tokenDiversity: { score: Math.round(tokenScore), raw: data.tokenCount + ' token accounts' },
      recentActivity: { score: Math.round(activityScore), raw: data.recentActivity + ' txs in last 30 days' },
      executableBonus: { score: executableBonus, raw: data.executable ? 'Program account' : 'Wallet account' },
      errorPenalty: { score: -errorPenalty, raw: Math.round(data.errorRatio * 100) + '% failed transactions' },
      sanctionsCheck: { score: 0, raw: sanctionsResult.status, source: sanctionsResult.source }
    },
    chains: ['solana:mainnet'],
    dataSource: 'Solana RPC (api.mainnet-beta.solana.com) + OFAC Sanctions Screening',
    timestamp: new Date().toISOString()
  };
}

// SOLANA REPUTATION ENDPOINT
app.get('/reputation/solana/:address', gate('0.001'), async (req, res) => {
  try {
    const { address } = req.params;
    const score = await getSolanaScore(address);
    logSnapshot('solana', address, score);
    res.json(score);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// SOLANA SIGNED REPUTATION ENDPOINT
app.get('/reputation/solana/signed/:address', gate('0.01'), async (req, res) => {
  try {
    const { address } = req.params;
    const score = await getSolanaScore(address);
    const crypto = require('crypto');
    const privateKey = fs.readFileSync(process.env.NULUCRE_PRIVATE_KEY_PATH || '/root/agents/nulucre-private.pem', 'utf8');
    const payload = { wallet: score.wallet, network: score.network, score: score.score, status: score.status, timestamp: score.timestamp };
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64');
    const sign = crypto.createSign('SHA256');
    sign.update(payloadB64);
    const signature = sign.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' }, 'base64');
    logSnapshot('solana-signed', address, score);
    res.json({ ...score, proof: { signature, algorithm: 'ECDSA-P256', signedBy: 'nulucre.com', verifyAt: 'https://nulucre.com/.well-known/jwks.json', payload: payloadB64 } });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});



// ── Free Public Cohort Routes ──────────────────────────────────────────────────

const SNAPSHOT_FILE = '/root/agents/reputation-oracle/score-snapshots.ndjson';
const ATTEST_FILE   = '/root/agents/reputation-oracle/cohort-attestations.json';

function loadSnapshots() {
  try {
    const lines = fs.readFileSync(SNAPSHOT_FILE, 'utf8').trim().split('\n');
    return lines.filter(l => l.trim()).map(l => JSON.parse(l));
  } catch { return []; }
}

function loadAttestations() {
  try {
    return JSON.parse(fs.readFileSync(ATTEST_FILE, 'utf8'));
  } catch { return []; }
}

app.get('/cohort', (req, res) => {
  const records = loadSnapshots();
  const attestations = loadAttestations();
  const cohorts = {};
  for (const r of records) {
    const id = r.cohort_id || r.cohort || 'jan2027-v1';
    if (!cohorts[id]) cohorts[id] = { cohort_id: id, record_count: 0, chains: [] };
    cohorts[id].record_count++;
  }
  for (const a of attestations) {
    if (cohorts[a.cohort_id]) {
      cohorts[a.cohort_id].attested = true;
      cohorts[a.cohort_id].attested_at = a.attested_at;
      cohorts[a.cohort_id].sha256 = a.sha256;
      cohorts[a.cohort_id].chains = Object.keys(a.chains || {}).filter(c => a.chains[c]?.tx && a.chains[c].tx !== 'SKIP');
    }
  }
  res.json({ cohorts: Object.values(cohorts), free_tier_note: "Cohort validation data is free and public.", verify_docs: "https://nulucre.com/verify" });
});

app.get('/cohort/:id', (req, res) => {
  const id = req.params.id;
  const allRecords = loadSnapshots();
  const records = allRecords.filter(r => (r.cohort_id || r.cohort || 'jan2027-v1') === id);
  if (!records.length) return res.status(404).json({ error: 'Cohort not found' });
  const attestations = loadAttestations().find(a => a.cohort_id === req.params.id) || null;
  res.json({ cohort_id: req.params.id, record_count: records.length, attestation: attestations ? { sha256: attestations.sha256, attested_at: attestations.attested_at, chains: attestations.chains } : null, records: records.map(r => ({ chain: r.chain, wallet: r.wallet, label: r.label, score_at_seed: r.score_at_seed, status_at_seed: r.status_at_seed, seeded: r.seeded })) });
});

app.get('/cohort/:id/wallet/:address', (req, res) => {
  const addr = req.params.address.toLowerCase();
  const records = loadSnapshots().filter(r => (r.cohort_id || r.cohort || 'jan2027-v1') === req.params.id && (r.wallet?.toLowerCase() === addr || r.wallet === req.params.address));
  if (!records.length) return res.status(404).json({ error: 'Wallet not found in cohort' });
  res.json({ cohort_id: req.params.id, wallet: req.params.address, snapshots: records.map(r => ({ seeded: r.seeded, score: r.score_at_seed, status: r.status_at_seed, breakdown: r.breakdown })) });
});

app.get('/cohort/:id/attestation', (req, res) => {
  const attest = loadAttestations().find(a => a.cohort_id === req.params.id);
  if (!attest) return res.status(404).json({ error: 'No attestation found for this cohort' });
  res.json({ ...attest, how_to_verify: ["1. Download from https://github.com/vjshaw/nulucre-data", "2. Run: sha256sum score-snapshots-" + (attest.snapshot_date||'') + ".ndjson", "3. Compare to sha256 field above", "4. Confirm hash in Stellar explorer link above"] });
});
// ── End Free Public Cohort Routes ──────────────────────────────────────────────

app.listen(PORT, () => console.log(`Reputation Oracle running on :${PORT}`));

async function fetchDebankData(wallet) {
  const apiKey = process.env.DEBANK_API_KEY;
  if (!apiKey) return { protocolCount: 0 };
  try {
    const res = await axios.get(
      `https://pro-openapi.debank.com/v1/user/used_chain_list?id=${wallet}`,
      { headers: { 'AccessKey': apiKey } }
    );
    return { protocolCount: res.data?.length || 0 };
  } catch { return { protocolCount: 0 }; }
}

async function getScoreWithDebank(wallet) {
  const [ethData, debankData] = await Promise.allSettled([
    getScore(wallet),
    getDeFiActivity(wallet)
  ]);
  const base = ethData.status === 'fulfilled' ? ethData.value : { score: 0, status: 'RISKY', breakdown: {} };
  const debank = debankData.status === 'fulfilled' ? debankData.value : { protocolCount: 0 };
  const defiScore = Math.min(debank.protocolCount * 2, 20);
  const finalScore = Math.max(0, Math.min(100, base.score + defiScore));
  const status = finalScore>=80?'TRUSTED':finalScore>=60?'VERIFIED':finalScore>=40?'CAUTION':finalScore>=20?'RISKY':'BLACKLISTED';
  return {
    ...base,
    score: finalScore,
    status,
    breakdown: {
      ...base.breakdown,
      defiActivity: { score: defiScore, raw: debank.protocolCount + ' protocols' }
    }
  };
}

async function fetchBaseData(wallet) {
  const key = process.env.ETHERSCAN_API_KEY;
  try {
    const url = `https://api.etherscan.io/v2/api?chainid=8453&module=account&action=txlist&address=${wallet}&startblock=0&endblock=99999999&sort=asc&apikey=${key}`;
    const r = await axios.get(url);
    const list = Array.isArray(r.data.result) ? r.data.result : [];
    return { baseTxCount: list.length };
  } catch { return { baseTxCount: 0 }; }
}

async function getFullScore(wallet) {
  const [baseScore, baseData] = await Promise.allSettled([
    getScoreWithDebank(wallet),
    fetchBaseData(wallet)
  ]);
  const base = baseScore.status === 'fulfilled' ? baseScore.value : { score: 0, status: 'RISKY', breakdown: {} };
  const baseChain = baseData.status === 'fulfilled' ? baseData.value : { baseTxCount: 0 };
  const baseTxScore = Math.min(Math.log10(baseChain.baseTxCount + 1) * 5, 10);
  const finalScore = Math.max(0, Math.min(100, base.score + baseTxScore));
  const status = finalScore>=80?'TRUSTED':finalScore>=60?'VERIFIED':finalScore>=40?'CAUTION':finalScore>=20?'RISKY':'BLACKLISTED';
  return {
    ...base,
    score: finalScore,
    status,
    breakdown: {
      ...base.breakdown,
      baseActivity: { score: Math.round(baseTxScore), raw: baseChain.baseTxCount + ' base txs' }
    }
  };
}

async function fetchMoralisData(wallet) {
  const apiKey = process.env.MORALIS_API_KEY;
  if (!apiKey) return { protocolCount: 0 };
  try {
    const res = await axios.get(
      `https://deep-index.moralis.io/api/v2.2/wallets/${wallet}/defi/summary?chain=eth`,
      { headers: { 'X-API-Key': apiKey } }
    );
    const protocols = res.data?.active_protocols || 0;
    return { protocolCount: protocols };
  } catch { return { protocolCount: 0 }; }
}

async function getDeFiActivity(wallet) {
  const debank = await fetchDebankData(wallet);
  if (debank.protocolCount > 0) return debank;
  const moralis = await fetchMoralisData(wallet);
  return moralis;
}

async function fetchAlchemyData(wallet) {
  const apiKey = process.env.ALCHEMY_API_KEY;
  if (!apiKey) return { alchemyTxCount: 0, chainCount: 0 };
  try {
    const chains = [
      { name: 'polygon', url: `https://polygon-mainnet.g.alchemy.com/v2/${apiKey}` },
      { name: 'arbitrum', url: `https://arb-mainnet.g.alchemy.com/v2/${apiKey}` },
      { name: 'optimism', url: `https://opt-mainnet.g.alchemy.com/v2/${apiKey}` }
    ];
    const results = await Promise.allSettled(
      chains.map(chain =>
        axios.post(chain.url, {
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_getTransactionCount',
          params: [wallet, 'latest']
        })
      )
    );
    let alchemyTxCount = 0;
    let chainCount = 0;
    results.forEach(r => {
      if (r.status === 'fulfilled') {
        const count = parseInt(r.value.data.result, 16) || 0;
        if (count > 0) { alchemyTxCount += count; chainCount++; }
      }
    });
    return { alchemyTxCount, chainCount };
  } catch { return { alchemyTxCount: 0, chainCount: 0 }; }
}

async function getFullScoreV2(wallet) {
  const [ethData, debankData, baseData, alchemyData] = await Promise.allSettled([
    fetchEtherscanData(wallet),
    getDeFiActivity(wallet),
    fetchBaseData(wallet),
    fetchAlchemyData(wallet)
  ]);
  const eth = ethData.status === 'fulfilled' ? ethData.value : { txCount: 0, ageInDays: 0 };
  const defi = debankData.status === 'fulfilled' ? debankData.value : { protocolCount: 0 };
  const base = baseData.status === 'fulfilled' ? baseData.value : { baseTxCount: 0 };
  const alchemy = alchemyData.status === 'fulfilled' ? alchemyData.value : { alchemyTxCount: 0, chainCount: 0 };
  const ageScore = Math.min(eth.ageInDays / 365 * 30, 30);
  const txScore = Math.min(Math.log10(eth.txCount + 1) * 10, 40);
  const defiScore = Math.min(defi.protocolCount * 2, 20);
  const baseScore = Math.min(Math.log10(base.baseTxCount + 1) * 5, 10);
  const chainScore = Math.min(alchemy.chainCount * 2, 6);
  const multiScore = Math.min(Math.log10(alchemy.alchemyTxCount + 1) * 2, 4);
  const rawScore = ageScore + txScore + defiScore + baseScore + chainScore + multiScore;
  const finalScore = Math.max(0, Math.min(100, Math.round(rawScore)));

  // Sanctions check — must run before INSUFFICIENT_DATA so sanctioned wallets are never mislabeled
  const sanctionsResult = await checkStellarSanctions(wallet);
  if (sanctionsResult.sanctioned) {
    return { wallet, score: 0, status: 'BLACKLISTED', message: 'Address matches sanctions list', sanctionsCheck: { matches: sanctionsResult.matches, source: sanctionsResult.source }, timestamp: new Date().toISOString() };
  }

  // Thin-wallet check — after sanctions so a sanctioned thin wallet still gets BLACKLISTED
  if (eth.txCount < 5) {
    return { wallet, score: null, status: 'INSUFFICIENT_DATA', message: 'Too few transactions to score reliably', reason: 'transaction_count_below_threshold', threshold: 5, actual: eth.txCount, timestamp: new Date().toISOString() };
  }

  const status = finalScore>=80?'TRUSTED':finalScore>=60?'VERIFIED':finalScore>=40?'CAUTION':finalScore>=20?'RISKY':'BLACKLISTED';
  return {
    wallet, score: finalScore, status,
    breakdown: {
      walletAge: { score: Math.round(ageScore), raw: Math.round(eth.ageInDays) + ' days' },
      txVolume: { score: Math.round(txScore), raw: eth.txCount + ' txs' },
      defiActivity: { score: Math.round(defiScore), raw: defi.protocolCount + ' protocols' },
      baseActivity: { score: Math.round(baseScore), raw: base.baseTxCount + ' base txs' },
      multiChain: { score: Math.round(chainScore + multiScore), raw: alchemy.chainCount + ' chains active' }
    },
    chains: ['ethereum', 'base', 'polygon', 'arbitrum', 'optimism'],
    timestamp: new Date().toISOString()
  };
}

async function fetchEtherscanData(wallet) {
  const key = process.env.ETHERSCAN_API_KEY;
  const url = `https://api.etherscan.io/v2/api?chainid=1&module=account&action=txlist&address=${wallet}&startblock=0&endblock=99999999&sort=asc&apikey=${key}`;
  try {
    const r = await axios.get(url);
    const list = Array.isArray(r.data.result) ? r.data.result : [];
    const txCount = list.length;
    let ageInDays = 0;
    if (txCount > 0 && list[0]?.timeStamp) {
      ageInDays = (Date.now() - parseInt(list[0].timeStamp) * 1000) / 86400000;
    }
    return { txCount, ageInDays };
  } catch { return { txCount: 0, ageInDays: 0 }; }
}

const crypto = require('crypto');

function signScore(scoreData) {
  try {
    const keyPath = process.env.NULUCRE_PRIVATE_KEY_PATH;
    if (!keyPath) return null;
    const privateKey = fs.readFileSync(keyPath, 'utf8');
    const payload = JSON.stringify({
      wallet: scoreData.wallet,
      score: scoreData.score,
      status: scoreData.status,
      timestamp: scoreData.timestamp
    });
    const sign = crypto.createSign('SHA256');
    sign.update(payload);
    const signature = sign.sign(privateKey, 'base64');
    return {
      signature,
      algorithm: 'ECDSA-P256',
      signedBy: 'nulucre.com',
      verifyAt: 'https://nulucre.com/.well-known/jwks.json',
      payload: Buffer.from(payload).toString('base64')
    };
  } catch { return null; }
}

app.get('/reputation/signed/:wallet', gate('0.01'), async (req, res) => {
  const { wallet } = req.params;
  if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) {
    return res.status(400).json({ error: 'Invalid wallet address' });
  }
  try {
    const score = await getFullScoreV3(wallet);
    const proof = signScore(score);
    res.json({ ...score, proof });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function fetchAnkrData(wallet) {
  const apiKey = process.env.ANKR_API_KEY;
  if (!apiKey) return { ankrChainCount: 0, ankrTxCount: 0 };
  try {
    const res = await axios.post(
      `https://rpc.ankr.com/multichain/${apiKey}`,
      {
        jsonrpc: '2.0',
        method: 'ankr_getAccountBalance',
        params: {
          walletAddress: wallet,
          onlyWhitelisted: false
        },
        id: 1
      }
    );
    const assets = res.data?.result?.assets || [];
    const activeChains = new Set(assets.map(a => a.blockchain)).size;
    return { ankrChainCount: activeChains, ankrTxCount: assets.length };
  } catch { return { ankrChainCount: 0, ankrTxCount: 0 }; }
}

async function getFullScoreV3(wallet) {
  const [ethData, debankData, baseData, alchemyData, ankrData] = await Promise.allSettled([
    fetchEtherscanData(wallet),
    getDeFiActivity(wallet),
    fetchBaseData(wallet),
    fetchAlchemyData(wallet),
    fetchAnkrData(wallet)
  ]);
  const eth = ethData.status === 'fulfilled' ? ethData.value : { txCount: 0, ageInDays: 0 };
  const defi = debankData.status === 'fulfilled' ? debankData.value : { protocolCount: 0 };
  const base = baseData.status === 'fulfilled' ? baseData.value : { baseTxCount: 0 };
  const alchemy = alchemyData.status === 'fulfilled' ? alchemyData.value : { alchemyTxCount: 0, chainCount: 0 };
  const ankr = ankrData.status === 'fulfilled' ? ankrData.value : { ankrChainCount: 0, ankrTxCount: 0 };

  const ageScore = Math.min(eth.ageInDays / 365 * 30, 30);
  const txScore = Math.min(Math.log10(eth.txCount + 1) * 10, 40);
  const defiScore = Math.min(defi.protocolCount * 2, 20);
  const baseScore = Math.min(Math.log10(base.baseTxCount + 1) * 5, 10);
  const alchemyChainScore = Math.min(alchemy.chainCount * 2, 6);
  const alchemyTxScore = Math.min(Math.log10(alchemy.alchemyTxCount + 1) * 2, 4);
  const ankrScore = Math.min(ankr.ankrChainCount * 1.5, 10);

  const rawScore = ageScore + txScore + defiScore + baseScore + alchemyChainScore + alchemyTxScore + ankrScore;
  const finalScore = Math.max(0, Math.min(100, Math.round(rawScore)));
  const status = finalScore>=80?'TRUSTED':finalScore>=60?'VERIFIED':finalScore>=40?'CAUTION':finalScore>=20?'RISKY':'BLACKLISTED';

  return {
    wallet, score: finalScore, status,
    breakdown: {
      walletAge: { score: Math.round(ageScore), raw: Math.round(eth.ageInDays) + ' days' },
      txVolume: { score: Math.round(txScore), raw: eth.txCount + ' txs' },
      defiActivity: { score: Math.round(defiScore), raw: defi.protocolCount + ' protocols' },
      baseActivity: { score: Math.round(baseScore), raw: base.baseTxCount + ' base txs' },
      multiChain: { score: Math.round(alchemyChainScore + alchemyTxScore), raw: alchemy.chainCount + ' EVM chains' },
      ankrCoverage: { score: Math.round(ankrScore), raw: ankr.ankrChainCount + ' chains with assets' }
    },
    chains: ['ethereum', 'base', 'polygon', 'arbitrum', 'optimism', 'ankr-81-chains'],
    timestamp: new Date().toISOString()
  };
}

// ============================================
// STELLAR NATIVE WALLET SCORING — TRANCHE 1
// ============================================

async function fetchStellarHorizonData(gAddress) {
  try {
    const [accountRes, txRes, opsRes, claimableRes, effectsRes] = await Promise.allSettled([
      axios.get(`https://horizon.stellar.org/accounts/${gAddress}`, { timeout: 10000 }),
      axios.get(`https://horizon.stellar.org/accounts/${gAddress}/transactions?limit=200&order=asc`, { timeout: 10000 }),
      axios.get(`https://horizon.stellar.org/accounts/${gAddress}/operations?limit=200`, { timeout: 10000 }),
      axios.get(`https://horizon.stellar.org/claimable_balances?claimant=${gAddress}&limit=20`, { timeout: 10000 }),
      axios.get(`https://horizon.stellar.org/accounts/${gAddress}/effects?limit=200`, { timeout: 10000 })
    ]);
    const account = accountRes.status === 'fulfilled' ? accountRes.value.data : null;
    const txs = txRes.status === 'fulfilled' ? txRes.value.data?._embedded?.records || [] : [];
    const ops = opsRes.status === 'fulfilled' ? opsRes.value.data?._embedded?.records || [] : [];
    const claimable = claimableRes.status === 'fulfilled' ? claimableRes.value.data?._embedded?.records || [] : [];
    const effects = effectsRes.status === 'fulfilled' ? effectsRes.value.data?._embedded?.records || [] : [];
    if (!account) return null;
    const createdAt = txs.length > 0 ? new Date(txs[0].created_at) : new Date();
    const ageInDays = Math.floor((Date.now() - createdAt.getTime()) / (1000 * 60 * 60 * 24));
    const txCount = txs.length;
    const opCount = ops.length;
    const balances = account.balances || [];
    const assetCount = balances.filter(b => b.asset_type !== 'native').length;
    const xlmBalance = parseFloat(balances.find(b => b.asset_type === 'native')?.balance || '0');
    const subentryCount = account.subentry_count || 0;
    const lastModified = account.last_modified_time || null;
    const claimableCount = claimable.length;
    const sorobanOps = ops.filter(op => op.type === 'invoke_host_function').length;
    const lpOps = effects.filter(e =>
      e.type === 'liquidity_pool_deposited' ||
      e.type === 'liquidity_pool_withdrew' ||
      e.type === 'liquidity_pool_trade'
    ).length;
    const realPayments = ops.filter(op =>
      op.type === 'payment' && parseFloat(op.amount || '0') > 0.01
    ).length;
    const spamTxs = ops.filter(op =>
      op.type === 'payment' && parseFloat(op.amount || '0') < 0.001
    ).length;
    const spamRatio = opCount > 0 ? spamTxs / opCount : 0;
    return {
      ageInDays, txCount, opCount, assetCount, xlmBalance,
      subentryCount, lastModified, claimableCount, sorobanOps,
      lpOps, realPayments, spamRatio
    };
  } catch { return null; }
}

async function fetchStellarExpertData(gAddress) {
  try {
    const res = await axios.get(
      `https://api.stellar.expert/explorer/public/account/${gAddress}`,
      { timeout: 10000 }
    );
    const data = res.data || {};
    const trades = data.trades || 0;
    const payments = data.payments || 0;
    const trustlines = data.trustlines || 0;
    return { trades, payments, trustlines };
  } catch { return { trades: 0, payments: 0, trustlines: 0 }; }
}

async function checkStellarSanctions(gAddress) {
  try {
    const apiKey = process.env.OFAC_API_KEY;
    if (!apiKey) return { sanctioned: false, matches: 0, source: 'OFAC API', status: 'UNCHECKED' };
    const res = await axios.post('https://api.ofac-api.com/v4/search', {
      apiKey,
      sources: ['SDN', 'NONSDN', 'EU', 'UN'],
      cases: [{ id: gAddress, name: gAddress, cryptoId: gAddress }]
    }, { timeout: 8000, headers: { 'Content-Type': 'application/json' } });
    const results = res.data?.results || [];
    const matches = results.filter(r => r.matchCount > 0);
    if (matches.length > 0) {
      return {
        sanctioned: true,
        matches: matches[0].matchCount,
        source: 'OFAC/UN/EU SDN',
        status: 'SANCTIONED'
      };
    }
    return { sanctioned: false, matches: 0, source: 'OFAC/UN/EU SDN', status: 'CLEAR' };
  } catch {
    return { sanctioned: false, matches: 0, source: 'OFAC API unavailable', status: 'UNCHECKED' };
  }
}

async function getStellarScore(gAddress) {
  if (!gAddress || !gAddress.startsWith('G') || gAddress.length !== 56) {
    throw new Error('Invalid Stellar address — must start with G and be 56 characters');
  }

  const [horizonData, expertData] = await Promise.allSettled([
    fetchStellarHorizonData(gAddress),
    fetchStellarExpertData(gAddress)
  ]);

  const horizon = horizonData.status === 'fulfilled' && horizonData.value ? horizonData.value : {
    ageInDays: 0, txCount: 0, opCount: 0, assetCount: 0, xlmBalance: 0, subentryCount: 0, claimableCount: 0, sorobanOps: 0, lpOps: 0, realPayments: 0, spamRatio: 0
  };
  const expert = expertData.status === 'fulfilled' ? expertData.value : { trades: 0, payments: 0, trustlines: 0 };

  // SCORING ALGORITHM
  // Account Age — max 25 points
  const ageScore = Math.min(horizon.ageInDays / 365 * 25, 25);
  // Transaction Volume — max 20 points
  const txScore = Math.min(Math.log10(horizon.txCount + 1) * 8, 20);
  // Asset Diversity — max 15 points
  const assetScore = Math.min(horizon.assetCount * 4, 15);
  // DEX Participation — max 10 points
  const dexScore = Math.min(expert.trades * 1.5, 10);
  // Network Trust Score — max 10 points
  const trustScore = Math.min(
    (expert.trustlines * 2) + (horizon.xlmBalance > 10 ? 5 : 0) + (horizon.subentryCount * 1),
    10
  );
  // Claimable Balance Activity — max 5 points (Stellar-native signal)
  const claimableScore = Math.min((horizon.claimableCount || 0) * 1, 5);
  // Soroban Contract Interactions — max 5 points (Stellar-native signal)
  const sorobanScore = Math.min((horizon.sorobanOps || 0) * 2, 5);
  // Liquidity Pool Participation — max 5 points (Stellar-native signal)
  const lpScore = Math.min((horizon.lpOps || 0) * 1, 5);
  // Spam Penalty — subtract up to 5 points
  const spamPenalty = Math.min(Math.round((horizon.spamRatio || 0) * 10), 5);
  const rawScore = ageScore + txScore + assetScore + dexScore + trustScore + claimableScore + sorobanScore + lpScore - spamPenalty;
  const finalScore = Math.max(0, Math.min(100, Math.round(rawScore)));

  // Sanctions check — must run before INSUFFICIENT_DATA
  const sanctionsResult = await checkStellarSanctions(gAddress);
  if (sanctionsResult.sanctioned) {
    return { wallet: gAddress, network: 'stellar:pubnet', score: 0, status: 'BLACKLISTED', message: 'Address matches sanctions list', sanctionsCheck: { matches: sanctionsResult.matches, source: sanctionsResult.source }, timestamp: new Date().toISOString() };
  }

  // Thin-wallet check — after sanctions
  if (horizon.txCount < 3) {
    return { wallet: gAddress, network: 'stellar:pubnet', score: null, status: 'INSUFFICIENT_DATA', message: 'Too few transactions to score reliably', reason: 'transaction_count_below_threshold', threshold: 3, actual: horizon.txCount, timestamp: new Date().toISOString() };
  }

  const status = finalScore>=80?'TRUSTED':finalScore>=60?'VERIFIED':finalScore>=40?'CAUTION':finalScore>=20?'RISKY':'BLACKLISTED';
  const finalStatus = status;
  const finalScoreAdj = finalScore;
  return {
    wallet: gAddress,
    network: 'stellar:pubnet',
    score: finalScoreAdj,
    status: finalStatus,
    breakdown: {
      accountAge: { score: Math.round(ageScore), raw: horizon.ageInDays + ' days' },
      txVolume: { score: Math.round(txScore), raw: horizon.txCount + ' transactions' },
      assetDiversity: { score: Math.round(assetScore), raw: horizon.assetCount + ' assets held' },
      dexParticipation: { score: Math.round(dexScore), raw: expert.trades + ' DEX trades' },
      networkTrust: { score: Math.round(trustScore), raw: expert.trustlines + ' trustlines' },
      claimableActivity: { score: Math.round(claimableScore), raw: (horizon.claimableCount || 0) + ' claimable balances' },
      sorobanUsage: { score: Math.round(sorobanScore), raw: (horizon.sorobanOps || 0) + ' contract interactions' },
      liquidityPools: { score: Math.round(lpScore), raw: (horizon.lpOps || 0) + ' LP interactions' },
      spamPenalty: { score: -spamPenalty, raw: Math.round((horizon.spamRatio || 0) * 100) + '% spam ratio' },
      sanctionsCheck: { score: sanctionsResult.sanctioned ? -100 : 0, raw: sanctionsResult.status, source: sanctionsResult.source }
    },
    chains: ['stellar:pubnet'],
    dataSource: 'Horizon API + Stellar Expert + OFAC Sanctions Screening',
    timestamp: new Date().toISOString()
  };
}

// STELLAR REPUTATION ENDPOINT
app.get('/reputation/stellar/:gAddress', gate('0.001'), async (req, res) => {
  try {
    const { gAddress } = req.params;
    const score = await getStellarScore(gAddress);
    logSnapshot('stellar', gAddress, score);
    res.json(score);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});


// STELLAR SIGNED REPUTATION ENDPOINT
app.get('/reputation/stellar/signed/:gAddress', gate('0.01'), async (req, res) => {
  try {
    const { gAddress } = req.params;
    const score = await getStellarScore(gAddress);
    logSnapshot('stellar-signed', gAddress, score);
    const crypto = require('crypto');
    const privateKey = fs.readFileSync(process.env.NULUCRE_PRIVATE_KEY_PATH || '/root/agents/nulucre-private.pem', 'utf8');
    const payload = {
      wallet: score.wallet,
      network: score.network,
      score: score.score,
      status: score.status,
      timestamp: score.timestamp
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64');
    const sign = crypto.createSign('SHA256');
    sign.update(payloadB64);
    const signature = sign.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' }, 'base64');
    res.json({
      ...score,
      proof: {
        signature,
        algorithm: 'ECDSA-P256',
        signedBy: 'nulucre.com',
        verifyAt: 'https://nulucre.com/.well-known/jwks.json',
        payload: payloadB64
      }
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

