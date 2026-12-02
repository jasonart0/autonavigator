export function findModuleDemo(demos, question) {
  const command = question.normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/^(?:please )?/, '')
    .replace(/^(?:show me (?:how to use )?|explain |demonstrate |open |go to |how (?:do i use|to use) |how does |what is )/, '')
    .replace(/^the /, '').replace(/(?: work| module| tab| ka demo| dikhao| explain karo| please)+$/, '');
  return demos.find(({ aliases }) => aliases.includes(command));
}

export function moduleDemoLines(demo) {
  return {
    intro: `Let's look at ${demo.name} in Maximus EHR.`,
    description: `I'll open the ${demo.tab} tab and explain what you can do there.`,
    open: `I'll click ${demo.tab} in the main navigation.`,
    overview: demo.overview,
    result: `The ${demo.tab} tab is open.`,
    outro: `That is where to find ${demo.name}.`,
  };
}
