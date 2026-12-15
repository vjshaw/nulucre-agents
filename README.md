# Nulucre Agents — Wallet Reputation Oracle for AI Agents

Wallet trust scores for EVM, Solana, XRPL and Stellar addresses, paid per call over x402 micropayments. No API keys and no accounts: an agent pays $0.001 USDC on Base and gets the score.

- **Base URL:** https://agents.nulucre.com
- **Methodology:** https://agents.nulucre.com/methodology
- **MCP server (read-only, rate-limited):** https://mcp.nulucre.com/mcp
- **Website:** https://nulucre.com

## Endpoints (x402 v2)

| Endpoint | Price | Description |
|---|---|---|
| `GET /v2/reputation/{wallet}` | $0.001 USDC | EVM wallet score |
| `GET /v2/reputation/solana/{address}` | $0.001 USDC | Solana wallet score |
| `GET /v2/reputation/xrpl/{address}` | $0.001 USDC | XRPL wallet score |
| `GET /v2/reputation/stellar/{address}` | $0.001 USDC | Stellar wallet score |
| `GET /health` | free | Health check |
| `GET /methodology` | free | Scoring methodology |

A malformed address returns `400` and is not charged.

The earlier v1 routes (`/reputation/...`) are retired and return `410`. Signed (ECDSA) scores are being migrated to v2 and are currently unavailable.

## Payment

| Network | Token | Pay to |
|---|---|---|
| Base mainnet (`eip155:8453`) | USDC | `0xd97C122cB81894213C67Bcc774448955d09915bC` |

Payments are verified and settled through the Coinbase CDP facilitator. Stellar and Solana addresses can be scored, but payment is on Base only.

How a call works:

1. The agent calls an endpoint without payment and receives `402 Payment Required` with a `PAYMENT-REQUIRED` header describing the price, network and asset.
2. The agent signs a USDC payment and retries with a `PAYMENT-SIGNATURE` header.
3. The server returns the score and a `PAYMENT-RESPONSE` header confirming settlement.

## Sanctions screening

| Chain | Coverage |
|---|---|
| EVM, Solana, XRPL | The address is checked for a direct match against the U.S. Treasury OFAC SDN list, refreshed daily. A listed address scores 0 and returns `BLACKLISTED`. |
| Stellar | **Not covered.** The OFAC SDN list has no Stellar address type, so Stellar results report `sanctionsCheck` as `UNCHECKED` and say why. |

Every response includes a `sanctionsCheck` field. Limits:

- Exact address matching only. It does not trace funds or identify indirect exposure.
- OFAC states that its address listings are not likely to be exhaustive.
- If the list is unavailable or stale, the result says `UNCHECKED` rather than `CLEAR`.
- Results are informational and are not legal or compliance advice.

## Response

Abbreviated example for a Solana address:

```json
{
  "wallet": "So11111111111111111111111111111111111111112",
  "network": "solana:mainnet",
  "score": 45,
  "status": "CAUTION",
  "breakdown": {
    "accountAge": { "score": 0, "raw": "0 days" },
    "txVolume": { "score": 18, "raw": "200 transactions" },
    "solBalance": { "score": 15, "raw": "1944.6768 SOL" },
    "tokenDiversity": { "score": 10, "raw": "408 token accounts" }
  }
}
```

Scores come from live public chain data, so two calls made minutes apart can differ slightly. The full list of signals and how they are weighted is in the [methodology](https://agents.nulucre.com/methodology).

## Quick start

```bash
# Free health check
curl https://agents.nulucre.com/health

# Unpaid call: returns 402 with a PAYMENT-REQUIRED header
curl -i https://agents.nulucre.com/v2/reputation/solana/So11111111111111111111111111111111111111112
```

To pay and receive the score, use an x402 v2 client such as `@x402/fetch`.

## Discovery

- x402 discovery: https://agents.nulucre.com/.well-known/x402
- OpenAPI: https://agents.nulucre.com/openapi.json

## MCP tools

All read-only: `nulucre_score_evm`, `nulucre_score_solana`, `nulucre_score_xrpl`, `nulucre_score_stellar`, `nulucre_cohort_list`, `nulucre_cohort_attestation`. Each score tool takes an `address`. Connector use is rate-limited and shared across callers; use the paid endpoints above for production.

## Contact

contact@nulucre.com

MIT License — © 2026 Nulucre Inc.
