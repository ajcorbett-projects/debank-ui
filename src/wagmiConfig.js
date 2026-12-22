import { http, createConfig } from "wagmi";
import { baseSepolia } from "wagmi/chains";
import { injected } from "wagmi/connectors";

export const DEBANK_V3_ADDRESS = "YOUR_DEBANK_V3_ADDRESS";
export const CIRCLE_USDC_ADDRESS = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

export const config = createConfig({
  chains: [baseSepolia],
  connectors: [injected()],
  transports: {
    [baseSepolia.id]: http("https://" + "sepolia.base.org"),
  },
});
