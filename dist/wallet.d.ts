/** Gitignored file, created with mode 0600, that holds a generated Neo X signing key. */
export declare const GENERATED_KEY_FILE = ".agent-key";
export interface GeneratedWallet {
    address: string;
    privateKey: string;
}
/**
 * Generate a signing key for a project whose wallet answer was left empty.
 * Solana keys are base58 secret keys; every other chain gets a 0x-prefixed EVM key.
 */
export declare function generateAgentWallet(chain: string): GeneratedWallet;
