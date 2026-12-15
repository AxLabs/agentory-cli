import type { WizardAnswers } from "./wizard.js";
export declare function generateProject(answers: WizardAnswers): Promise<void>;
/**
 * Write a file that holds (or points at) a signing key: owner read/write only (0600).
 * The mode is set again after writing because writeFile applies it only when it creates the file.
 * With `exclusive`, an existing file is never overwritten, so a key already on disk is not lost.
 */
export declare function writeSecretFile(projectPath: string, filePath: string, content: string, options?: {
    exclusive?: boolean;
}): Promise<void>;
