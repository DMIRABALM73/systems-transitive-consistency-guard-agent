import { DefaultSandbox, defineSandbox } from "eve/sandbox";

// Files under agent/sandbox/workspace/ seed /workspace in every new session.
export const environment = DefaultSandbox.environment();

export default defineSandbox(() => environment.open());
