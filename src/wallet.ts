import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { isSolanaChain } from "./config-solana.js";

/** Gitignored file, created with mode 0600, that holds a generated Neo X signing key. */
export const GENERATED_KEY_FILE = ".agent-key";

export interface GeneratedWallet {
    address: string;
    privateKey: string;
}

/**
 * Generate a signing key for a project whose wallet answer was left empty.
 * Solana keys are base58 secret keys; every other chain gets a 0x-prefixed EVM key.
 */
export function generateAgentWallet(chain: string): GeneratedWallet {
    if (isSolanaChain(chain)) {
        const keypair = Keypair.generate();
        return { address: keypair.publicKey.toBase58(), privateKey: bs58.encode(keypair.secretKey) };
    }
    const privateKey = generatePrivateKey();
    return { address: privateKeyToAccount(privateKey).address, privateKey };
}
