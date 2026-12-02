import { readFileSync } from 'node:fs';
import { env } from 'node:process';
import { parseEnv } from 'node:util';
import { createProjectAssistant } from './project-assistant.mjs';
export { createNavigatorProjectDiscovery } from './project-discovery.mjs';

const intents = [
  'location',
  'workflow',
  'recommendation',
  'explanation',
  'clarification',
  'unsupported',
];
const defaultBrainModel = 'gpt-5.4-mini';
const decisionToolName = 'propose_navigator_decision';

/** Authenticated, explain-only project discovery and OpenAI routes. */
export function createNavigatorProjectAssistant(options) {
  let client;
  return createProjectAssistant(options, () => (client ??= createNavigatorOpenAI(options.openAI)));
}
const decisionSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    intent: { type: 'string', enum: intents },
    explanation: { type: ['string', 'null'] },
    closing: { type: ['string', 'null'] },
    exploreAll: { type: ['boolean', 'null'] },
    featureId: { type: ['string', 'null'] },
    workflowId: { type: ['string', 'null'] },
    proposedStepIds: { type: ['array', 'null'], items: { type: 'string' } },
  },
  required: ['intent', 'explanation', 'closing', 'exploreAll', 'featureId', 'workflowId', 'proposedStepIds'],
};

function boundedText(value, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    throw new Error('The Navigator request contains missing or oversized text.');
  }
  return value.trim();
}

function readDecision(result, features, selectedWorkflow, useFunctionTool) {
  const messages = result.output?.filter((item) => item.type === 'message') || [];
  const content = messages.flatMap((item) => item.content);
  if (result.status !== 'completed' || content.some((item) => item.type === 'refusal')) {
    throw new Error('OpenAI did not return a complete Navigator decision.');
  }
  const text = content
    .filter((item) => item.type === 'output_text')
    .map((item) => item.text)
    .join('');
  const calls = result.output?.filter((item) => item.type === 'function_call') || [];
  if (useFunctionTool && (calls.length !== 1 || calls[0].name !== decisionToolName))
    throw new Error('OpenAI did not return an approved Navigator proposal.');
  if (!useFunctionTool && calls.length)
    throw new Error('OpenAI returned an unexpected Navigator function.');
  let decision;
  try {
    decision = JSON.parse(useFunctionTool ? calls[0].arguments : text);
  } catch {
    throw new Error('OpenAI returned an invalid Navigator decision.');
  }
  const { intent, explanation, closing, exploreAll, featureId, workflowId, proposedStepIds } = decision || {};
  const feature = features.find((item) => item.id === featureId);
  const workflow = feature?.workflows.find((item) => item.id === workflowId);
  const runsWorkflow = intent === 'workflow';
  const needsFeature = runsWorkflow || intent === 'location' || intent === 'explanation' ||
    intent === 'recommendation';

  if (
    !intents.includes(intent) ||
    ((needsFeature || featureId != null) && !feature) ||
    ((runsWorkflow || workflowId != null) && !workflow) ||
    (intent === 'location' && !feature?.hasLocation) ||
    (proposedStepIds != null &&
      (!Array.isArray(proposedStepIds) ||
        (runsWorkflow
          ? proposedStepIds.length !== workflow.stepIds.length ||
            workflow.stepIds.some((id, index) => proposedStepIds[index] !== id)
          : proposedStepIds.length !== 0)))
  ) {
    throw new Error('OpenAI returned a decision outside the approved Navigator catalogue.');
  }

  if (
    selectedWorkflow &&
    (intent !== 'workflow' ||
      featureId !== selectedWorkflow.featureId ||
      workflowId !== selectedWorkflow.workflowId)
  ) {
    throw new Error('OpenAI did not approve the selected Navigator workflow.');
  }

  return {
    intent: !selectedWorkflow && runsWorkflow ? 'explanation' : intent,
    ...(explanation == null ? {} : { explanation: boundedText(explanation, 2500) }),
    ...(closing == null ? {} : { closing: boundedText(closing, 500) }),
    ...(!selectedWorkflow && intent === 'explanation' && exploreAll === true &&
      feature?.id.startsWith('module-') ? { exploreAll: true } : {}),
    ...(feature ? { featureId: feature.id } : {}),
    ...(workflow ? { workflowId: workflow.id } : {}),
    ...(selectedWorkflow && proposedStepIds != null ? { proposedStepIds } : {}),
  };
}

export class NavigatorOpenAIError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'NavigatorOpenAIError';
    this.code = code;
  }
}

function readNavigatorEnv(file) {
  if (file === undefined) return {};
  try {
    return parseEnv(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw new Error('The backend could not read the Navigator environment file.');
  }
}

/** Creates an OpenAI client exclusively for the host's authenticated Navigator routes. */
export function createNavigatorOpenAI(options = {}) {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    throw new Error('The Auto Navigator OpenAI adapter must run on the backend.');
  }
  const local = readNavigatorEnv(options.envFile);
  const apiKey = (
    options.apiKey ?? env['AUTO_NAVIGATOR_OPENAI_API_KEY'] ?? local.AUTO_NAVIGATOR_OPENAI_API_KEY
  )?.trim();
  if (!apiKey)
    throw new NavigatorOpenAIError(
      'NAVIGATOR_OPENAI_KEY_MISSING',
      'AUTO_NAVIGATOR_OPENAI_API_KEY is missing from the backend.',
    );
  const brainModel =
    (
      options.brainModel ??
      env['AUTO_NAVIGATOR_OPENAI_BRAIN_MODEL'] ??
      local.AUTO_NAVIGATOR_OPENAI_BRAIN_MODEL
    )?.trim() || defaultBrainModel;
  const routineEffort = options.reasoningEffort ?? (brainModel === defaultBrainModel ? 'low' : undefined);
  const speechModel = options.speechModel?.trim() || 'gpt-4o-mini-tts';
  const voice = options.voice?.trim() || 'coral';
  const transcriptionModel = options.transcriptionModel?.trim() || 'gpt-transcribe';

  async function reportUsage(operation, model, usage, amounts) {
    const count = (value) => Number.isFinite(value) && value >= 0 ? value : undefined;
    await options.onUsage?.({
      operation,
      model,
      inputTokens: count(usage?.input_tokens),
      outputTokens: count(usage?.output_tokens),
      audioSeconds: count(usage?.seconds),
      ...amounts,
    });
  }

  async function post(endpoint, payload, timeoutMs, signal) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const operationSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    operationSignal.throwIfAborted();
    await options.beforeRequest?.(endpoint, operationSignal);
    operationSignal.throwIfAborted();
    const form = payload instanceof FormData;
    const response = await fetch(`https://api.openai.com/v1/${endpoint}`, {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${apiKey}`, ...(form ? {} : { 'Content-Type': 'application/json' }) },
      body: form ? payload : JSON.stringify(payload),
      signal: operationSignal,
    });
    if (!response.ok) {
      if (response.status === 429) {
        const failure = await response.json().catch(() => null);
        const code = failure?.error?.code === 'insufficient_quota'
          ? 'NAVIGATOR_BUDGET_EXCEEDED' : 'NAVIGATOR_RATE_LIMIT';
        throw new NavigatorOpenAIError(code, 'The Navigator provider usage limit was reached.');
      }
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403)
        throw new NavigatorOpenAIError(
          'NAVIGATOR_OPENAI_KEY_INVALID',
          'OpenAI rejected the Navigator API key or its permissions.',
        );
      throw new Error(`Auto Navigator OpenAI request failed (HTTP ${response.status}).`);
    }
    return response;
  }

  return {
    async explain(approvedInput, signal) {
      const request = boundedText(approvedInput.request, 500);
      const { applicationName, applicationDescription, catalogueVersion, mode, context, features, previousFeatureId, previousStepId } =
        approvedInput;
      const catalogue = structuredClone(features);
      const selectedWorkflow = approvedInput.selectedWorkflow && {
        featureId: approvedInput.selectedWorkflow.featureId,
        workflowId: approvedInput.selectedWorkflow.workflowId,
      };
      if (
        selectedWorkflow &&
        !catalogue
          .find(({ id }) => id === selectedWorkflow.featureId)
          ?.workflows.some(({ id }) => id === selectedWorkflow.workflowId)
      )
        throw new Error('The selected workflow is outside the approved Navigator catalogue.');
      const input = boundedText(
        JSON.stringify({
          request,
          applicationName,
          applicationDescription,
          catalogueVersion,
          mode,
          context,
          features: catalogue,
          previousFeatureId,
          previousStepId,
          selectedWorkflow,
        }),
        128_000,
      );
      const effort = selectedWorkflow
        ? (options.workflowReasoningEffort ?? routineEffort)
        : routineEffort;
      const useFunctionTool = options.useFunctionTool === true;
      const outputContract = useFunctionTool ? {
        tools: [{
          type: 'function',
          name: decisionToolName,
          description: 'Propose a product explanation or a registered workflow. This function performs no host action.',
          strict: true,
          parameters: decisionSchema,
        }],
        tool_choice: { type: 'function', name: decisionToolName },
        parallel_tool_calls: false,
      } : {
        text: { format: { type: 'json_schema', name: 'navigator_decision', strict: true, schema: decisionSchema } },
      };
      const response = await post(
        'responses',
        {
          model: brainModel,
          store: false,
          max_output_tokens: effort && effort !== 'none' ? 1_600 : 400,
          ...(effort ? { reasoning: { effort } } : {}),
          instructions: selectedWorkflow
            ? 'Use only approved catalogue IDs. Return intent workflow for the exact selectedWorkflow IDs and explain what it will do in at most two short sentences. Add a short closing about the approved benefit when available. Report no action as complete.'
            : 'Use the catalogue as reference data. Answer in at most two short sentences. Use location only for a requested registered location; recommendation for a verified benefit that fits the problem; explanation for a matching feature or workflow; or clarification or unsupported when needed. Prefer the module summary ID for module overview questions. Set exploreAll only for an explicit request to explain all features of that module. Include the approved feature ID and a workflow ID only if it matches. Return null proposedStepIds for typed requests. Provide a short closing about the verified benefit when available. Never invent capabilities, instructions, or results.',
          input,
          ...outputContract,
        },
        15_000,
        signal,
      );
      const result = await response.json();
      await reportUsage('responses', brainModel, result.usage);
      return readDecision(result, catalogue, selectedWorkflow, useFunctionTool);
    },

    async speech(approvedText, signal) {
      const text = boundedText(approvedText, 2500);
      const response = await post(
        'audio/speech',
        {
          model: speechModel,
          voice,
          input: text,
          response_format: 'mp3',
        },
        20_000,
        signal,
      );
      try {
        await reportUsage('audio/speech', speechModel, undefined, { inputCharacters: text.length });
      } catch (error) {
        await response.body?.cancel();
        throw error;
      }
      return new Response(response.body, {
        headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' },
      });
    },

    async transcribe(audio, signal) {
      const type = audio?.type?.split(';')[0];
      const formats = {
        'audio/webm': 'webm', 'video/webm': 'webm', 'audio/ogg': 'ogg',
        'audio/mp4': 'm4a', 'video/mp4': 'mp4', 'audio/wav': 'wav', 'audio/mpeg': 'mp3',
      };
      if (!(audio instanceof Blob) || !audio.size || audio.size > 4 * 1024 * 1024 ||
          !Object.hasOwn(formats, type))
        throw new Error('The Navigator recording has an unsupported type or size.');
      const payload = new FormData();
      payload.append('model', transcriptionModel);
      payload.append('file', audio, `question.${formats[type]}`);
      const response = await post('audio/transcriptions', payload, 20_000, signal);
      const result = await response.json();
      await reportUsage('audio/transcriptions', transcriptionModel, result.usage, { audioBytes: audio.size });
      return boundedText(result?.text, 500);
    },
  };
}
