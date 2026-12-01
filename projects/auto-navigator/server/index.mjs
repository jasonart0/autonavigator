import { env } from 'node:process';

const intents = [
  'location',
  'workflow',
  'recommendation',
  'explanation',
  'clarification',
  'unsupported',
];
const decisionSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    intent: { type: 'string', enum: intents },
    explanation: { type: ['string', 'null'] },
    featureId: { type: ['string', 'null'] },
    workflowId: { type: ['string', 'null'] },
    proposedStepIds: { type: ['array', 'null'], items: { type: 'string' } },
  },
  required: ['intent', 'explanation', 'featureId', 'workflowId', 'proposedStepIds'],
};

function boundedText(value, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    throw new Error('The Navigator request contains missing or oversized text.');
  }
  return value.trim();
}

function readDecision(result, features, selectedWorkflow) {
  const messages = result.output?.filter((item) => item.type === 'message') || [];
  const content = messages.flatMap((item) => item.content);
  if (result.status !== 'completed' || content.some((item) => item.type === 'refusal')) {
    throw new Error('OpenAI did not return a complete Navigator decision.');
  }
  const output = content
    .filter((item) => item.type === 'output_text')
    .map((item) => item.text)
    .join('');
  let decision;
  try {
    decision = JSON.parse(output);
  } catch {
    throw new Error('OpenAI returned an invalid Navigator decision.');
  }
  const { intent, explanation, featureId, workflowId, proposedStepIds } = decision || {};
  const feature = features.find((item) => item.id === featureId);
  const workflow = feature?.workflows.find((item) => item.id === workflowId);
  const runsWorkflow = intent === 'workflow' || intent === 'recommendation';
  const needsFeature = runsWorkflow || intent === 'location' || intent === 'explanation';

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
    intent: !selectedWorkflow && needsFeature ? 'explanation' : intent,
    ...(explanation == null ? {} : { explanation: boundedText(explanation, 2500) }),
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

/** Creates an OpenAI client exclusively for the host's authenticated Navigator routes. */
export function createNavigatorOpenAI(options = {}) {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    throw new Error('The Auto Navigator OpenAI adapter must run on the backend.');
  }
  const apiKey = (options.apiKey ?? env['AUTO_NAVIGATOR_OPENAI_API_KEY'])?.trim();
  if (!apiKey)
    throw new NavigatorOpenAIError(
      'NAVIGATOR_OPENAI_KEY_MISSING',
      'AUTO_NAVIGATOR_OPENAI_API_KEY is missing from the backend.',
    );
  const brainModel =
    (options.brainModel ?? env['AUTO_NAVIGATOR_OPENAI_BRAIN_MODEL'])?.trim() || 'gpt-4.1-mini';
  const speechModel = options.speechModel?.trim() || 'gpt-4o-mini-tts';
  const voice = options.voice?.trim() || 'coral';

  async function post(endpoint, payload, timeoutMs, signal) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await fetch(`https://api.openai.com/v1/${endpoint}`, {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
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
      const { applicationName, mode, context, features, previousFeatureId, previousStepId } =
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
          mode,
          context,
          features: catalogue,
          previousFeatureId,
          previousStepId,
          selectedWorkflow,
        }),
        128_000,
      );
      const response = await post(
        'responses',
        {
          model: brainModel,
          store: false,
          max_output_tokens: 700,
          instructions: selectedWorkflow
            ? 'Use only approved catalogue IDs. Return intent workflow for the exact selectedWorkflow IDs and explain what it will do. Report no action as complete.'
            : 'Use only approved catalogue IDs. Always explain typed requests without taking any action, even when worded as commands. Use explanation with the matching approved feature ID, or clarification or unsupported when no match. Report no action as complete.',
          input,
          text: {
            format: {
              type: 'json_schema',
              name: 'navigator_decision',
              strict: true,
              schema: decisionSchema,
            },
          },
        },
        15_000,
        signal,
      );
      return readDecision(await response.json(), catalogue, selectedWorkflow);
    },

    async speech(approvedText, signal) {
      const response = await post(
        'audio/speech',
        {
          model: speechModel,
          voice,
          input: boundedText(approvedText, 2500),
          response_format: 'mp3',
        },
        20_000,
        signal,
      );
      return new Response(response.body, {
        headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' },
      });
    },
  };
}
