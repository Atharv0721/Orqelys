export const platformIdentity = "Orqelys — an Agentic AI & Autonomous Workflow Automation Platform";
export const isIntroductionRequest = prompt => /^\s*(?:(?:hi|hello|hey)[,!.\s]+)?(?:who are you|what are you|what is orqelys|introduce yourself|tell me about yourself)[.!?\s]*$/i.test(prompt || "");
export const isModelIdentityRequest = prompt => /^\s*(?:please\s+)?(?:what|which)\s+(?:underlying\s+)?(?:ai\s+|language\s+|llm\s+)?model\s+(?:are you(?: using)?|do you use|powers you|is answering|is this)[.!?\s]*$/i.test(prompt || "");
