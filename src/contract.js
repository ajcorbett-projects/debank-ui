export const BASE_SEPOLIA_CHAIN_ID = "0x14a34";
export const DEBANK_ADDRESS = "0xaA74b64E7cF72D9989824C1994EC6be5B0e9DE14";
export const USDC_ADDRESS = "0xba50Cd2A20f6DA35D788639E581bca8d0B5d4D5f";

export const DEBANK_ABI = [
  "function totalBalanceOf(address user) view returns (uint256)",
  "function calculateYield(address user) view returns (uint256)",
  "function principalDeposited(address user) view returns (uint256)",
  "function totalManagedAssets() view returns (uint256)",
  "function deposit(uint256 amount) external",
  "function withdraw(uint256 amount) external",
  "function withdrawAll() external returns (uint256)",
  "function transfer(address to, uint256 amount) external",
];

export const ERC20_ABI = [
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) external returns (bool)",
  "function decimals() view returns (uint8)",
];
