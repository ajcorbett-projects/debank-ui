import "./App.css";
import { useState, useEffect, useCallback } from "react";
import {
  useAccount,
  useConnect,
  useDisconnect,
  useSwitchChain,
  useReadContract,
  useWriteContract,
  useSignTypedData,
  usePublicClient,
} from "wagmi";
import { baseSepolia } from "wagmi/chains";
import { formatUnits, parseUnits, hexToSignature, toHex } from "viem";
import { DEBANK_V3_ADDRESS, USDC_ADDRESS, DEBANK_V3_ABI, ERC20_ABI } from "./contract";

const INDEXER_BASE = "http://localhost:3001";

export default function App() {
  const [page, setPage] = useState("overview");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const [depositAmt, setDepositAmt] = useState("");
  const [withdrawAmt, setWithdrawAmt] = useState("");
  const [transferTo, setTransferTo] = useState("");
  const [transferAmt, setTransferAmt] = useState("");

  const [indexerData, setIndexerData] = useState({ lastSyncedBlock: 0, events: [] });
  const [indexerError, setIndexerError] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);

  const { address, isConnected, chainId } = useAccount();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { signTypedDataAsync } = useSignTypedData();
  const publicClient = usePublicClient();

  const { data: rawWalletUsdc = 0n, refetch: refetchUsdc } = useReadContract({
    address: USDC_ADDRESS,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 6000 },
  });

  const { data: rawShares = 0n, refetch: refetchShares } = useReadContract({
    address: DEBANK_V3_ADDRESS,
    abi: DEBANK_V3_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 6000 },
  });

  const { data: rawVaultUsdc = 0n, refetch: refetchAssets } = useReadContract({
    address: DEBANK_V3_ADDRESS,
    abi: DEBANK_V3_ABI,
    functionName: "convertToAssets",
    args: [rawShares],
    query: { enabled: rawShares > 0n, refetchInterval: 6000 },
  });

  const { data: isPaused = false } = useReadContract({
    address: DEBANK_V3_ADDRESS,
    abi: DEBANK_V3_ABI,
    functionName: "paused",
    query: { refetchInterval: 10000 },
  });

  const refreshAll = async () => {
    await Promise.all([refetchUsdc(), refetchShares(), refetchAssets()]);
  };

  const fetchIndexerEvents = useCallback(async () => {
    try {
      const res = await fetch(`${INDEXER_BASE}/api/history`);
      if (!res.ok) throw new Error();
      setIndexerData(await res.json());
      setIndexerError("");
    } catch {
      setIndexerError("Indexer offline. Run `node indexer.js` in ~/debank-indexer.");
    }
  }, []);

  useEffect(() => {
    if (page === "indexer") fetchIndexerEvents();
  }, [page, fetchIndexerEvents]);

  // 1. Gasless EIP-3009 Deposit (0 ETH needed by user)
  const handleGaslessDeposit = async () => {
    if (!depositAmt || Number(depositAmt) <= 0 || !address) return;
    try {
      setBusy(true);
      const assets = parseUnits(depositAmt, 6);
      const validAfter = 0n;
      const validBefore = BigInt(Math.floor(Date.now() / 1000) + 3600);
      const nonce = toHex(crypto.getRandomValues(new Uint8Array(32)));

      setStatus("Sign free EIP-3009 authorization in MetaMask (0 ETH gas)...");
      const signatureHex = await signTypedDataAsync({
        domain: {
          name: "USDC",
          version: "2",
          chainId: baseSepolia.id,
          verifyingContract: USDC_ADDRESS,
        },
        types: {
          TransferWithAuthorization: [
            { name: "from", type: "address" },
            { name: "to", type: "address" },
            { name: "value", type: "uint256" },
            { name: "validAfter", type: "uint256" },
            { name: "validBefore", type: "uint256" },
            { name: "nonce", type: "bytes32" },
          ],
        },
        primaryType: "TransferWithAuthorization",
        message: {
          from: address,
          to: DEBANK_V3_ADDRESS,
          value: assets,
          validAfter,
          validBefore,
          nonce,
        },
      });

      const sig = hexToSignature(signatureHex);
      setStatus("Sending signed authorization to Relayer...");

      const res = await fetch(`${INDEXER_BASE}/api/relay-deposit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          depositor: address,
          assets: assets.toString(),
          validAfter: validAfter.toString(),
          validBefore: validBefore.toString(),
          nonce,
          v: Number(sig.v),
          r: sig.r,
          s: sig.s,
        }),
      });

      const result = await res.json();
      if (!result.ok) throw new Error(result.error);

      setDepositAmt("");
      await refreshAll();
      setStatus(`Gasless deposit confirmed! Tx: ${result.txHash.slice(0, 10)}...`);
    } catch (err) {
      setStatus(`Gasless deposit failed: ${err.shortMessage || err.message}`);
    } finally {
      setBusy(false);
    }
  };

    const handleStandardDeposit = async (e) => {
    e.preventDefault();
    if (!depositAmt || Number(depositAmt) <= 0 || !address) return;
    try {
      setBusy(true);
      const assets = parseUnits(depositAmt, 6);
      setStatus("Step 1/2: Approving USDC...");
      const approveHash = await writeContractAsync({
        address: USDC_ADDRESS,
        abi: ERC20_ABI,
        functionName: "approve",
        args: [DEBANK_V3_ADDRESS, assets],
      });
      await publicClient.waitForTransactionReceipt({ hash: approveHash });

      setStatus("Step 2/2: Depositing USDC into DeBank V3...");
      const depHash = await writeContractAsync({
        address: DEBANK_V3_ADDRESS,
        abi: DEBANK_V3_ABI,
        functionName: "deposit",
        args: [assets, address],
      });
      await publicClient.waitForTransactionReceipt({ hash: depHash });

      setDepositAmt("");
      await refreshAll();
      setStatus("Standard deposit confirmed!");
    } catch (err) {
      setStatus(`Deposit failed: ${err.shortMessage || err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (e) => {
    e.preventDefault();
    if (!withdrawAmt || Number(withdrawAmt) <= 0 || !address) return;
    try {
      setBusy(true);
      setStatus("Withdrawing USDC...");
      const hash = await writeContractAsync({
        address: DEBANK_V3_ADDRESS,
        abi: DEBANK_V3_ABI,
        functionName: "withdraw",
        args: [parseUnits(withdrawAmt, 6), address, address],
      });
      await publicClient.waitForTransactionReceipt({ hash });
      setWithdrawAmt("");
      await refreshAll();
      setStatus("Withdrawal confirmed!");
    } catch (err) {
      setStatus(`Withdraw failed: ${err.shortMessage || err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRedeemAll = async () => {
    if (rawShares === 0n || !address) return;
    try {
      setBusy(true);
      setStatus("Redeeming 100% of dbUSDC3 shares...");
      const hash = await writeContractAsync({
        address: DEBANK_V3_ADDRESS,
        abi: DEBANK_V3_ABI,
        functionName: "redeem",
        args: [rawShares, address, address],
      });
      await publicClient.waitForTransactionReceipt({ hash });
      await refreshAll();
      setStatus("100% of dbUSDC3 shares redeemed!");
    } catch (err) {
      setStatus(`Redeem failed: ${err.shortMessage || err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async (e) => {
    e.preventDefault();
    if (!transferTo || !transferAmt || Number(transferAmt) <= 0) return;
    try {
      setBusy(true);
      const sharesToSend = await publicClient.readContract({
        address: DEBANK_V3_ADDRESS,
        abi: DEBANK_V3_ABI,
        functionName: "convertToShares",
        args: [parseUnits(transferAmt, 6)],
      });
      setStatus("Transferring dbUSDC3 shares...");
      const hash = await writeContractAsync({
        address: DEBANK_V3_ADDRESS,
        abi: DEBANK_V3_ABI,
        functionName: "transfer",
        args: [transferTo, sharesToSend],
      });
      await publicClient.waitForTransactionReceipt({ hash });
      setTransferTo("");
      setTransferAmt("");
      await refreshAll();
      setStatus("Transfer confirmed!");
    } catch (err) {
      setStatus(`Transfer failed: ${err.shortMessage || err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const walletUsdcFmt = Number(formatUnits(rawWalletUsdc, 6)).toFixed(4);
  const sharesFmt = Number(formatUnits(rawShares, 9)).toFixed(4);
  const vaultUsdcFmt = Number(formatUnits(rawVaultUsdc, 6)).toFixed(6);

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1>DeBank V3 • Neobank Vault</h1>
          <p className="subtitle">
            Base Sepolia ({DEBANK_V3_ADDRESS.slice(0, 6)}...{DEBANK_V3_ADDRESS.slice(-4)}) •{" "}
            <strong style={{ color: isPaused ? "#f87171" : "#10b981" }}>
              {isPaused ? "PAUSED (Exits Open)" : "ACTIVE"}
            </strong>
          </p>
        </div>

        {!isConnected ? (
          <button className="btn primary" onClick={() => connect({ connector: connectors[0] })}>
            Connect Wallet
          </button>
        ) : chainId !== baseSepolia.id ? (
          <button className="btn danger" onClick={() => switchChain({ chainId: baseSepolia.id })}>
            Switch to Base Sepolia
          </button>
        ) : (
          <button className="btn" onClick={() => disconnect()}>
            {address.slice(0, 6)}...{address.slice(-4)} (Disconnect)
          </button>
        )}
      </header>

      <nav className="navbar">
        {[
          ["overview", "Overview"],
          ["deposit", "Gasless Deposit"],
          ["withdraw", "Asymmetric Withdraw"],
          ["transfer", "Transfer dbUSDC3"],
          ["indexer", "On-Chain Event Indexer"],
        ].map(([key, label]) => (
          <button
            key={key}
            className={`nav-link ${page === key ? "active" : ""}`}
            onClick={() => setPage(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      {status && <div className="status-banner">{status}</div>}

      {page === "overview" && (
        <section className="stats-grid">
          <div className="card">
            <span className="label">Circle Wallet USDC</span>
            <strong className="value">{walletUsdcFmt} USDC</strong>
          </div>
          <div className="card">
            <span className="label">Vault Shares Held</span>
            <strong className="value">{sharesFmt} dbUSDC3</strong>
          </div>
          <div className="card highlight">
            <span className="label">Total Vault Value</span>
            <strong className="value">{vaultUsdcFmt} USDC</strong>
          </div>
        </section>
      )}

      {page === "deposit" && (
        <form className="card page-card" onSubmit={handleStandardDeposit}>
          <h2>Deposit Circle USDC</h2>
          <p className="subtitle">Available: <strong>{walletUsdcFmt} USDC</strong></p>
          <input
            type="number"
            step="any"
            placeholder="Amount (e.g. 2)"
            value={depositAmt}
            onChange={(e) => setDepositAmt(e.target.value)}
          />
          <button
            className="btn primary"
            type="button"
            onClick={handleGaslessDeposit}
            disabled={!isConnected || busy || isPaused}
          >
            ⚡ Gasless Deposit (0 ETH Needed)
          </button>
          <button className="btn" type="submit" disabled={!isConnected || busy || isPaused}>
            Standard Deposit (Approve + Deposit)
          </button>
        </form>
      )}

      {page === "withdraw" && (
        <form className="card page-card" onSubmit={handleWithdraw}>
          <h2>Asymmetric Withdraw / Redeem</h2>
          <p className="subtitle">
            Exits remain open even during an emergency pause. Value: <strong>{vaultUsdcFmt} USDC</strong>
          </p>
          <input
            type="number"
            step="any"
            placeholder="Amount to withdraw"
            value={withdrawAmt}
            onChange={(e) => setWithdrawAmt(e.target.value)}
          />
          <div className="btn-row">
            <button className="btn" type="submit" disabled={!isConnected || busy}>
              Withdraw USDC
            </button>
            <button className="btn danger" type="button" onClick={handleRedeemAll} disabled={!isConnected || busy}>
              Redeem All (100%)
            </button>
          </div>
        </form>
      )}

      {page === "transfer" && (
        <form className="card page-card" onSubmit={handleTransfer}>
          <h2>Transfer dbUSDC3 Shares</h2>
          <p className="subtitle">Available Value: <strong>{vaultUsdcFmt} USDC</strong></p>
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
          <button className="btn primary" type="submit" disabled={!isConnected || busy}>
            Send dbUSDC3 Tokens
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
            <div className="btn-row">
              <button
                className={`btn ${onlyMine ? "primary" : ""}`}
                style={{ flex: "none" }}
                onClick={() => setOnlyMine(!onlyMine)}
                disabled={!address}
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
                    if (!onlyMine || !address) return true;
                    const me = address.toLowerCase();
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
                      <td><a href={`https://sepolia.basescan.org{e.txHash}`} target="_blank" rel="noreferrer">BaseScan ↗</a></td>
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