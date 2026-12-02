import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

// No model is built in. The deployer picks one with AGENT_MODEL, an AI Gateway
// model ID of the form "<provider>/<model>".
// The agent only reasons over the text it is given, so it gets none of eve's
// default tools: no shell, file, web or subagent access.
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
