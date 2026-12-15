import type { WizardAnswers } from "./wizard.js";
import type { AgentService } from "./neox/types.js";
/** Build ERC-8004 service declarations from CLI wizard answers (Neo X projects). */
export declare function buildNeoxRegistrationServices(answers: WizardAnswers): AgentService[];
