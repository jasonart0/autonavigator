export function findModuleDemo(demos, question) {
  const command = question.normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/^(?:please )?/, '')
    .replace(/^(?:show me (?:how (?:to (?:use )?)?)?|walk me through |explain and demo |explain |demonstrate |open |go to |how (?:do i |to )(?:use )?|how does |what is )/, '')
    .replace(/^the /, '').replace(/(?: works?| module| tab| ka demo| dikhao| explain karo| please)+$/, '');
  return demos.find(({ aliases }) => aliases.includes(command));
}

export function moduleDemoLines(demo) {
  if (demo.steps?.length) {
    return {
      intro: `You can follow this walkthrough for ${demo.name} in Maximus EHR.`,
      description: demo.overview,
      open: demo.preview
        ? 'This is a practice preview. It uses sample text and does not open a patient chart.'
        : `You can open the ${demo.tab} tab from the main navigation.`,
      overview: demo.overview,
      result: `The ${demo.name} walkthrough is complete.`,
      outro: demo.preview
        ? 'Review the transcript and the draft before you make any change in the live chart.'
        : 'You can use these controls when you are ready to do this task.',
      steps: demo.steps.map(({ instruction }) => instruction),
    };
  }
  return {
    intro: `You can follow this walkthrough for ${demo.name} in Maximus EHR.`,
    description: `You can use the ${demo.tab} tab to access this workspace.`,
    open: `You can select ${demo.tab} in the main navigation to open this workspace.`,
    overview: demo.overview,
    result: `The ${demo.tab} tab is open.`,
    outro: `That is where to find ${demo.name}.`,
    steps: [],
  };
}
