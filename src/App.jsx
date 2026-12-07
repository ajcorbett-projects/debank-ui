import { useState, useEffect, useCallback } from "react";
import { BrowserProvider, Contract, formatUnits, parseUnits } from "ethers";
import {
  BASE_SEPOLIA_CHAIN_ID,
  DEBANK_ADDRESS,
  USDC_ADDRESS,
  DEBANK_ABI,
  ERC20_ABI,
} from "./contract";
import "./App.css";

const INDEXER_API = "http://localhost:3001/api/events";

export default function App() {
  const [page, setPage] = useState("overview"); // "overview" | "deposit" | "withdraw" | "transfer" | "indexer"
  const [account, setAccount] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);

  const [walletUsdc, setWalletUsdc] = useState("0.00");
  const [principal, setPrincipal] = useState("0.00");
  const [earnedYield, setEarnedYield] = useState("0.00");
  const [totalBalance, setTotalBalance] = useState("0.00");

  const [depositAmt, setDepositAmt] = useState("");
  const [withdrawAmt, setWithdrawAmt] = useState("");
  const [transferTo, setTransferTo] = useState("");
  const [transferAmt, setTransferAmt] = useState("");

  const [indexerData, setIndexerData] = useState({ lastSyncedBlock: 0, events: [] });
  const [indexerError, setIndexerError] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);

  const switchToBaseSepolia = async () => {
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: BASE_SEPOLIA_CHAIN_ID }],
      });
    } catch (err) {
      if (err.code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: BASE_SEPOLIA_CHAIN_ID,
              chainName: "Base Sepolia",
              nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
              rpcUrls: ["https://base.org"],
              blockExplorerUrls: ["https://basescan.org"],
            },
          ],
        });
      } else {
        throw err;
      }
    }
  };

  const loadBalances = useCallback(async (userAddr) => {
    if (!window.ethereum || !userAddr) return;
    const provider = new BrowserProvider(window.ethereum);
    const bank = new Contract(DEBANK_ADDRESS, DEBANK_ABI, provider);
    const usdc = new Contract(USDC_ADDRESS, ERC20_ABI, provider);

    const [rawWallet, rawPrincipal, rawYield, rawTotal] = await Promise.all([
      usdc.balanceOf(userAddr),
      bank.principalDeposited(userAddr),
      bank.calculateYield(userAddr),
      bank.totalBalanceOf(userAddr),
    ]);

    setWalletUsdc(Number(formatUnits(rawWallet, 6)).toFixed(4));
    setPrincipal(Number(formatUnits(rawPrincipal, 6)).toFixed(4));
    setEarnedYield(Number(formatUnits(rawYield, 6)).toFixed(6));
    setTotalBalance(Number(formatUnits(rawTotal, 6)).toFixed(6));
  }, []);

  const fetchIndexerEvents = useCallback(async () => {
    try {
      const res = await fetch(INDEXER_API);
      if (!res.ok) throw new Error("Indexer returned an error");
      const data = await res.json();
      setIndexerData(data);
      setIndexerError("");
    } catch {
      setIndexerError("Local Indexer offline. Start `node indexer.js` in ~/debank-indexer to view live logs.");
    }
  }, []);

  const connectWallet = async () => {
    if (!window.ethereum) {
      setStatus("Please install MetaMask to use DeBank.");
      return;
    }
    try {
      setLoading(true);
      await switchToBaseSepolia();
      const provider = new BrowserProvider(window.ethereum);
      const accounts = await provider.send("eth_requestAccounts", []);
      const activeAccount = accounts[0];
      setAccount(activeAccount);
      await loadBalances(activeAccount);
      setStatus("Connected to Base Sepolia!");
    } catch (err) {
      setStatus(`Connection error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (account) {
      const interval = setInterval(() => loadBalances(account), 8000);
      return () => clearInterval(interval);
    }
  }, [account, loadBalances]);

  useEffect(() => {
    if (page === "indexer") {
      fetchIndexerEvents();
    }
  }, [page, fetchIndexerEvents]);

  const handleDeposit = async (e) => {
    e.preventDefault();
    if (!depositAmt || Number(depositAmt) <= 0) return;
    try {
      setLoading(true);
      const provider = new BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const usdc = new Contract(USDC_ADDRESS, ERC20_ABI, signer);
      const bank = new Contract(DEBANK_ADDRESS, DEBANK_ABI, signer);

      const amountRaw = parseUnits(depositAmt, 6);
      const currentAllowance = await usdc.allowance(account, DEBANK_ADDRESS);

      if (currentAllowance < amountRaw) {
        setStatus("Step 1/2: Approving USDC spend in MetaMask...");
        const approveTx = await usdc.approve(DEBANK_ADDRESS, amountRaw);
        await approveTx.wait();
      }

      setStatus("Step 2/2: Depositing USDC into DeBank (Aave V3)...");
      const depositTx = await bank.deposit(amountRaw);
      await depositTx.wait();

      setDepositAmt("");
      await loadBalances(account);
      setStatus("Deposit confirmed and earning Aave V3 yield!");
    } catch (err) {
      setStatus(`Deposit failed: ${err.reason || err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleWithdraw = async (e) => {
    e.preventDefault();
    if (!withdrawAmt || Number(withdrawAmt) <= 0) return;
    try {
      setLoading(true);
      const provider = new BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const bank = new Contract(DEBANK_ADDRESS, DEBANK_ABI, signer);

      setStatus("Withdrawing USDC from Aave V3...");
      const tx = await bank.withdraw(parseUnits(withdrawAmt, 6));
      await tx.wait();

      setWithdrawAmt("");
      await loadBalances(account);
      setStatus("Withdrawal complete!");
    } catch (err) {
      setStatus(`Withdraw failed: ${err.reason || err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleWithdrawAll = async () => {
    try {
      setLoading(true);
      const provider = new BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const bank = new Contract(DEBANK_ADDRESS, DEBANK_ABI, signer);

      setStatus("Withdrawing 100% of principal + yield...");
      const tx = await bank.withdrawAll();
      await tx.wait();

      await loadBalances(account);
      setStatus("Full balance withdrawn cleanly to your wallet!");
    } catch (err) {
      setStatus(`Withdraw All failed: ${err.reason || err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleTransfer = async (e) => {
    e.preventDefault();
    if (!transferTo || !transferAmt || Number(transferAmt) <= 0) return;
    try {
      setLoading(true);
      const provider = new BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const bank = new Contract(DEBANK_ADDRESS, DEBANK_ABI, signer);

      setStatus("Transferring yield-bearing shares internally...");
      const tx = await bank.transfer(transferTo, parseUnits(transferAmt, 6));
      await tx.wait();

      setTransferTo("");
      setTransferAmt("");
      await loadBalances(account);
      setStatus("Internal transfer complete!");
    } catch (err) {
      setStatus(`Transfer failed: ${err.reason || err.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1>DeBank Aave V3 Vault</h1>
          <p className="subtitle">
            Base Sepolia ({DEBANK_ADDRESS.slice(0, 6)}...{DEBANK_ADDRESS.slice(-4)})
          </p>
        </div>
        <button className="btn primary" onClick={connectWallet} disabled={loading}>
          {account ? `${account.slice(0, 6)}...${account.slice(-4)}` : "Connect MetaMask"}
        </button>
      </header>

      <nav className="navbar">
        <button className={`nav-link ${page === "overview" ? "active" : ""}`} onClick={() => setPage("overview")}>
          Overview
        </button>
        <button className={`nav-link ${page === "deposit" ? "active" : ""}`} onClick={() => setPage("deposit")}>
          Deposit USDC
        </button>
        <button className={`nav-link ${page === "withdraw" ? "active" : ""}`} onClick={() => setPage("withdraw")}>
          Withdraw USDC
        </button>
        <button className={`nav-link ${page === "transfer" ? "active" : ""}`} onClick={() => setPage("transfer")}>
          Transfer Shares
        </button>
        <button className={`nav-link ${page === "indexer" ? "active" : ""}`} onClick={() => setPage("indexer")}>
          On-Chain Event Indexer
        </button>
      </nav>

      {status && <div className="status-banner">{status}</div>}

      {page === "overview" && (
        <>
          <section className="stats-grid">
            <div className="card">
              <span className="label">Wallet USDC</span>
              <strong className="value">{walletUsdc} USDC</strong>
            </div>
            <div className="card">
              <span className="label">Principal Deposited</span>
              <strong className="value">{principal} USDC</strong>
            </div>
            <div className="card highlight">
              <span className="label">Live Aave Yield Earned</span>
              <strong className="value">+{earnedYield} USDC</strong>
            </div>
            <div className="card">
              <span className="label">Total Vault Balance</span>
              <strong className="value">{totalBalance} USDC</strong>
            </div>
          </section>

          <section className="actions-grid">
            <div className="card">
              <h3>Deposit USDC</h3>
              <p className="subtitle">Supply USDC into Aave V3 and earn continuous yield.</p>
              <button className="btn primary" onClick={() => setPage("deposit")}>Go to Deposit →</button>
            </div>
            <div className="card">
              <h3>Withdraw USDC</h3>
              <p className="subtitle">Withdraw a partial amount or exit 100% of principal + yield.</p>
              <button className="btn" onClick={() => setPage("withdraw")}>Go to Withdraw →</button>
            </div>
            <div className="card">
              <h3>Transfer Vault Shares</h3>
              <p className="subtitle">Send yield-bearing shares instantly to another address.</p>
              <button className="btn" onClick={() => setPage("transfer")}>Go to Transfer →</button>
            </div>
            <div className="card">
              <h3>On-Chain Event Indexer</h3>
              <p className="subtitle">Inspect permanent deposit, withdrawal, and transfer logs.</p>
              <button className="btn" onClick={() => setPage("indexer")}>Open Ledger →</button>
            </div>
          </section>
        </>
      )}

      {page === "deposit" && (
        <form className="card page-card" onSubmit={handleDeposit}>
          <h2>Deposit USDC</h2>
          <p className="subtitle">Available in Wallet: <strong>{walletUsdc} USDC</strong></p>
          <input
            type="number"
            step="any"
            placeholder="Amount to deposit (e.g. 50)"
            value={depositAmt}
            onChange={(e) => setDepositAmt(e.target.value)}
          />
          <button className="btn primary" type="submit" disabled={!account || loading}>
            {account ? "Deposit to Aave V3" : "Connect MetaMask First"}
          </button>
        </form>
      )}

      {page === "withdraw" && (
        <form className="card page-card" onSubmit={handleWithdraw}>
          <h2>Withdraw USDC</h2>
          <p className="subtitle">Total Vault Balance: <strong>{totalBalance} USDC</strong></p>
          <input
            type="number"
            step="any"
            placeholder="Amount to withdraw (e.g. 25)"
            value={withdrawAmt}
            onChange={(e) => setWithdrawAmt(e.target.value)}
          />
          <div className="btn-row">
            <button className="btn" type="submit" disabled={!account || loading}>
              Withdraw Partial
            </button>
            <button className="btn danger" type="button" onClick={handleWithdrawAll} disabled={!account || loading}>
              Withdraw All (100%)
            </button>
          </div>
        </form>
      )}

      {page === "transfer" && (
        <form className="card page-card" onSubmit={handleTransfer}>
          <h2>Transfer Vault Shares</h2>
          <p className="subtitle">Transferable Vault Value: <strong>{totalBalance} USDC</strong></p>
          <input
            type="text"
            placeholder="Recipient 0x address"
            value={transferTo}
            onChange={(e) => setTransferTo(e.target.value)}
          />
          <input
            type="number"
            step="any"
            placeholder="USDC value to send"
            value={transferAmt}
            onChange={(e) => setTransferAmt(e.target.value)}
          />
          <button className="btn primary" type="submit" disabled={!account || loading}>
            {account ? "Send Instant Transfer" : "Connect MetaMask First"}
          </button>
        </form>
      )}

      {page === "indexer" && (
        <section className="card">
          <div className="header" style={{ marginBottom: "0.5rem" }}>
            <div>
              <h2 style={{ margin: 0 }}>DeBank On-Chain Event Indexer</h2>
              <p className="subtitle">Indexed up to block {indexerData.lastSyncedBlock}</p>
            </div>
            ////////////////////////
          <div className="btn-row">
              <button
                className={`btn ${onlyMine ? "primary" : ""}`}
                style={{ flex: "none" }}
                onClick={() => setOnlyMine(!onlyMine)}
                disabled={!account}
                title={!account ? "Connect MetaMask to filter by your address" : ""}
              >
                {onlyMine ? "My Transactions Only" : "All Vault Activity"}
              </button>
              <button className="btn" style={{ flex: "none" }} onClick={fetchIndexerEvents}>
                Refresh Logs
              </button>
            </div>
          </div>

          {indexerError ? (
            <p className="subtitle" style={{ color: "#f87171" }}>{indexerError}</p>
          ) : (
            <table className="history-table">
              <thead>

                <tr>
                  <th>Event</th>
                  <th>User</th>
                  <th>Destination</th>
                  <th>Amount</th>
                  <th>Block</th>
                  <th>Receipt</th>
                </tr>
              </thead>
              <tbody>
                {[...indexerData.events]
                  .filter((e) => {
                    if (!onlyMine || !account) return true;
                    const me = account.toLowerCase();
                    return (
                      e.user?.toLowerCase() === me ||
                      e.counterparty?.toLowerCase() === me
                    );
                  })               
                  .sort((a, b) => b.blockNumber - a.blockNumber)
                  .map((e, i) => (
                    <tr key={`${e.txHash}-${i}`}>
                      <td><strong>{e.type}</strong></td>
                      <td><code>{e.user.slice(0, 6)}...{e.user.slice(-4)}</code></td>
                      <td><code>{e.counterparty.startsWith("0x") ? `${e.counterparty.slice(0, 6)}...${e.counterparty.slice(-4)}` : e.counterparty}</code></td>
                      <td style={{ color: e.amount.startsWith("-") ? "#f87171" : "#10b981", fontWeight: 600 }}>{e.amount}</td>
                      <td>{e.blockNumber}</td>
                      <td><a href={`https://basescan.org{e.txHash}`} target="_blank" rel="noreferrer">BaseScan ↗</a></td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
