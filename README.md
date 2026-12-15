# Nulucre Agents — Wallet Reputation Oracle for AI Agents

[mcptry](https://mcptry.com/server/io.github.vjshaw/nulucre-wallet-reputation)

Real-time wallet trust scores across 4 chains, paid via x402 micropayments. No API keys, no accounts, no subscriptions — pure agent-to-agent commerce.

**Base URL:** https://agents.nulucre.com
**Methodology:** https://agents.nulucre.com/methodology
**MCP Server:** https://mcp.nulucre.com/mcp

## Endpoints

Current endpoints use x402 v2.

| Endpoint | Price | Description |
|---|---|---|
| `GET /v2/reputation/{wallet}` | $0.001 USDC | EVM wallet score |
| `GET /v2/reputation/solana/{address}` | $0.001 USDC | Solana wallet score |
| `GET /v2/reputation/xrpl/{address}` | $0.001 USDC | XRPL wallet score |
| `GET /v2/reputation/stellar/{address}` | $0.001 USDC | Stellar wallet score |
| `GET /reputation/signed/{wallet}` | $0.01 USDC | EVM score with ECDSA proof — temporarily unavailable while signed scores move to v2 |
| `GET /reputation/stellar/signed/{G-address}` | $0.01 USDC | Stellar score with ECDSA proof — temporarily unavailable while signed scores move to v2 |
| `POST /verify` | $0.01 USDC | DeFi TVL fact verification |
| `GET /tvl/{protocol}` | FREE | Raw TVL lookup |
| `GET /health` | FREE | Health check |
| `GET /methodology` | FREE | Scoring methodology |

A malformed address on a v2 route returns `400` and is not charged.

**Legacy v1 routes:** `GET /reputation/{wallet}` is the original EVM route and is superseded by `/v2/reputation/{wallet}`. The v1 routes for XRPL, Solana and Stellar (`/reputation/xrpl/...`, `/reputation/solana/...`, `/reputation/stellar/...`) are retired and return `410`.

## Payment Networks

| Network | Token | Pay To |
|---|---|---|
| Base Mainnet | USDC (ERC-20) | `0xd97C122cB81894213C67Bcc774448955d09915bC` |
| Stellar Pubnet | USDC (SEP-41) | Not currently accepted. Payment is on Base only. |
| Solana Mainnet | USDC (SPL) | Not currently accepted. Payment is on Base only. |

Stellar, Solana and XRPL addresses can all be scored; only the payment is on Base. Payments are verified and settled through the Coinbase CDP facilitator.

## Sanctions Screening

| Chain | Coverage |
|---|---|
| EVM, Solana, XRPL | The address is checked for a direct match against the U.S. Treasury OFAC SDN list, refreshed daily. A listed address scores 0 and returns `BLACKLISTED`. |
| Stellar | **Not covered.** The OFAC SDN list has no Stellar address type, so Stellar results report `sanctionsCheck` as `UNCHECKED` and say why. |

Every response includes a `sanctionsCheck` field. This is exact address matching only. It does not trace funds or identify indirect exposure. OFAC states that its address listings are not likely to be exhaustive. If the list is unavailable or stale, the result says `UNCHECKED` rather than `CLEAR`. Results are informational and are not legal or compliance advice.

## Score Bands

| Score | Status | Meaning |
|---|---|---|
| 80–100 | TRUSTED | Long history, high activity, broad multi-chain footprint |
| 60–79 | VERIFIED | Established wallet with meaningful on-chain history |
| 40–59 | CAUTION | Limited history or signals |
| 20–39 | RISKY | Very new, inactive, or abnormal patterns |
| 0–19 | BLACKLISTED | Sanctioned or near-zero activity |
| — | INSUFFICIENT_DATA | Fewer than 5 txs (EVM/Solana) or 3 txs (Stellar/XRPL) — not a risk verdict |

Full methodology: https://agents.nulucre.com/methodology

## Standard Response

```json
{
  "wallet": "0x123...abc",
  "score": 74,
  "status": "VERIFIED",
  "network": "evm",
  "breakdown": {
    "sanctionsCheck": { "score": 0, "raw": "CLEAR", "source": "OFAC SDN 2026-12-13" },
    "walletAge": { "score": 28, "raw": "3400 days" },
    "txVolume": { "score": 35, "raw": "2100 txs" },
    "defiActivity": { "score": 6, "raw": "3 protocols" },
    "multiChain": { "score": 5, "raw": "2 EVM chains" }
  },
  "timestamp": "2026-10-20T00:00:00.000Z"
}
```

Thin-file response:

```json
{
  "wallet": "0x123...abc",
  "score": null,
  "status": "INSUFFICIENT_DATA",
  "message": "Too few transactions to score reliably",
  "timestamp": "2026-10-20T00:00:00.000Z"
}
```

Scores come from live public chain data, so two calls made minutes apart can differ slightly.

## How x402 Payment Works

1. Agent calls an endpoint
2. Server returns `402 Payment Required` with a `PAYMENT-REQUIRED` header describing the price, network and asset (Base)
3. Agent signs a USDC payment
4. Agent includes it in the next request in a `PAYMENT-SIGNATURE` header
5. Server verifies and settles, then returns the score with a `PAYMENT-RESPONSE` header

No accounts. No API keys. Fully autonomous.

## Cryptographic Verification

Signed endpoints return an ECDSA-P256 signature verifiable against the Nulucre public key. Signed endpoints are temporarily unavailable while they move to v2.

- **JWKS:** https://nulucre.com/.well-known/jwks.json
- **Algorithm:** ECDSA-P256 / SHA-256 / IEEE P1363

## Agent Discovery

- https://agents.nulucre.com/.well-known/x402
- https://agents.nulucre.com/openapi.json
- https://agents.nulucre.com/reputation/
- https://nulucre.com/.well-known/agent.json
- https://nulucre.com/.well-known/x402.json
- https://nulucre.com/.well-known/jwks.json
- https://nulucre.com/openapi.json

## Quick Start

```bash
# Free health check
curl https://agents.nulucre.com/health

# Free TVL lookup
curl https://agents.nulucre.com/tvl/aave

# EVM wallet score (requires x402 payment)
curl https://agents.nulucre.com/v2/reputation/0xYourWalletAddress

# Stellar wallet score
curl https://agents.nulucre.com/v2/reputation/stellar/GYourStellarAddress

# XRPL wallet score
curl https://agents.nulucre.com/v2/reputation/xrpl/rYourXRPLAddress

# Solana wallet score
curl https://agents.nulucre.com/v2/reputation/solana/YourSolanaAddress

# Fact verification
curl -X POST https://agents.nulucre.com/verify \
  -H "Content-Type: application/json" \
  -d '{"claim": "Uniswap has $5B TVL", "protocol": "uniswap"}'
```

An unpaid call returns `402`. To pay and receive the score, use an x402 v2 client such as `@x402/fetch`.

## Stack

- Node.js + Express + PM2
- x402 payment protocol (Base), Coinbase CDP facilitator
- Etherscan V2, Alchemy, Ankr, DeBank/Moralis (EVM)
- Stellar Horizon + StellarExpert (Stellar)
- xrplcluster.com (XRPL)
- Solana Mainnet RPC (Solana)
- U.S. Treasury OFAC SDN list (sanctions screening)
- ECDSA-P256 cryptographic signing
- Nginx reverse proxy on Ubuntu VPS

## Links

- 🌐 Website: https://nulucre.com
- 📖 Methodology: https://agents.nulucre.com/methodology
- 🔌 MCP Server: https://mcp.nulucre.com/mcp
- 🔑 JWKS: https://nulucre.com/.well-known/jwks.json
- 📧 Contact: contact@nulucre.com

MIT License — © 2026 Nulucre Inc.
