import type { NavigatorFeature } from 'auto-navigator';

export const aiScribeFeature: NavigatorFeature = {
  id: 'ai-scribe',
  name: 'AI Scribe',
  description: 'AI Scribe prepares a draft note for review.',
  keywords: ['scribe', 'draft notes'],
  permission: 'scribe:view',
  presentation: {
    intro: 'Let me show you how AI Scribe works in {applicationName}.',
    outro: 'In {applicationName}, {featureName} gives you a draft to review, so you can start with a draft instead of a blank page.',
    demoWorkflowId: 'scribe-preview',
  },
  workflows: [
    {
      id: 'scribe-preview',
      name: 'Show a sample AI Scribe draft',
      description: 'Open a demo preview containing synthetic text.',
      expectedResult: 'The sample draft is visible in the preview.',
      steps: [
        {
          id: 'show-sample',
          screenId: 'scribe-demo',
          controlId: 'show-scribe-sample',
          instruction: 'Open the preview of a sample AI Scribe draft.',
          completionSignal: 'scribe-sample-visible',
          risk: 'read',
          allowDemo: true,
        },
      ],
    },
  ],
};
