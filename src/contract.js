import { parseAbi } from "viem";

export const DEBANK_V3_ADDRESS = "0x187d11783b0f976de2bf5cfdc7f75755101c36bc";
// Official Circle Base Sepolia USDC (supports native EIP-3009 transferWithAuthorization)
export const USDC_ADDRESS = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

export const DEBANK_V3_ABI = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function convertToAssets(uint256 shares) view returns (uint256)",
  "function convertToShares(uint256 assets) view returns (uint256)",
  "function paused() view returns (bool)",
  "function deposit(uint256 assets, address receiver) external returns (uint256)",
  "function withdraw(uint256 assets, address receiver, address owner) external returns (uint256)",
  "function redeem(uint256 shares, address receiver, address owner) external returns (uint256)",
  "function transfer(address to, uint256 value) external returns (bool)",
]);

export const ERC20_ABI = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) external returns (bool)",
]);
