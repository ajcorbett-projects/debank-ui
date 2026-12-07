# DeBank UI — Multi-Page Web3 Savings Dashboard

A clean, responsive 5-page **React + Vite** decentralized finance dashboard built with **ethers.js (v6)** and custom CSS. Connects directly to MetaMask on **Base Sepolia** to interact with the verified [`DeBank`](https://basescan.org) Aave V3 vault contract and a local Node.js event indexer.

## Pages & Features
* **Overview:** Displays live wallet USDC, principal deposited, accrued Aave V3 yield, and total vault balance with quick-navigation cards.
* **Deposit USDC:** Handles ERC-20 `approve` allowance checks and deposits USDC into Aave V3 in two guided steps.
* **Withdraw USDC:** Supports partial withdrawals as well as a one-click **Withdraw All (100%)** exit.
* **Transfer Shares:** Enables instant peer-to-peer internal transfers of yield-bearing vault shares.
* **On-Chain Event Indexer:** Connects to `debank-indexer` (`http://localhost:3001/api/events`) to display a live transaction ledger with a **My Transactions Only / All Vault Activity** wallet address filter and BaseScan receipt links.

## Quick Start

```bash
# Install dependencies
npm install

# Start the local Vite development server (http://localhost:5173)
npm run dev
```

## Tech Stack
* **Frontend:** React 19, Vite, Clean CSS
* **Web3 Integration:** ethers.js v6 (`BrowserProvider`, `Contract`, `parseUnits`, `formatUnits`)
* **Network:** Base Sepolia Testnet (`Chain ID: 84532`)
