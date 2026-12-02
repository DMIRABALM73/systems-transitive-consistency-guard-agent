import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

// No model is built in. The deployer picks one with AGENT_MODEL, an AI Gateway
// model ID of the form "<provider>/<model>".
// The agent only reads what it is given, so it starts with none of eve's
// default tools. agent/tools/ adds back the read-only ones it needs: no shell,
// write, web or subagent access.
export default defineAgent({
  defaultTools: false,
  model: defineDynamic(() => {
    const model = process.env.AGENT_MODEL;
    if (!model) {
      throw new Error("AGENT_MODEL is not set. Set it to the ID of the model the agent should use.");
    }
    return model;
  }),
  reasoning: "provider-default",
  compaction: {
    threshold: 0.7,
  },
});
