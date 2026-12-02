---
status: accepted
date: 2026-12-02
---
# Neo X mainnet writes require an explicit opt-in

Generated Neo X projects originally registered only on Neo X T4 and refused mainnet writes outright. Agentory production now lists agents registered on Neo X Mainnet, so the CLI must be able to register there too. Unlike the website, where a wallet asks the user to confirm each transaction, the CLI signs with a local private key without a prompt, so a misconfigured project could spend real GAS silently.

Each generated project pins its network in `src/agent-config.ts` (`chainId` and registry). `CHAIN_ID` in the environment may repeat that chain but cannot switch it, and every write still requires `eth_chainId` to equal it. Transactions on Neo X Mainnet are refused unless `NEOX_MAINNET_WRITES` is exactly `yes`; T4 needs no opt-in, and any other chain is refused. Preflight stays read-only and works on mainnet without the opt-in.

A per-run environment variable was chosen over an interactive prompt because generated projects also run unattended, and over a config flag because a committed flag would make every later run spend real GAS without a deliberate step.
