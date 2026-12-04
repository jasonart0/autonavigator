const normalize = (value) => value.normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  .replace(/^(?:please |can you |could you )+/, '')
  .replace(/^(?:show me (?:how (?:to (?:use )?)?)?|walk me through |give me |explain and demo |(?:just |only )?explain |demonstrate |demo |open |go to |how (?:do i |to )(?:use )?|how does |what is )/, '')
  .trim().replace(/^(?:(?:the|full|complete) |(?:a )?(?:demo|tutorial|walkthrough) (?:of|for) )+/, '')
  .replace(/(?: works?| feature| module| tab| ka demo| demo| tutorial| walkthrough| dikhao| explain karo| from start to finish| start to end| end to end| without (?:a )?demo| please)+$/, '');

/** Resolve developer-authored help phrases and speech without trusting client-provided text. */
export function createConfiguredNarration({ demos = [], explainers = [], combos = [] }, applicationName) {
  const registered = [];
  const byText = new Map();
  const usedDemos = new Set(combos.map(({ demoId }) => demoId));
  const usedExplainers = new Set(combos.map(({ explainerId }) => explainerId));

  function add(copy, demo, combo, explainer) {
    const name = copy.name;
    const description = (explainer?.description ?? copy.description).trim();
    const render = (text) => text?.replace(/\{(applicationName|featureName)\}/g,
      (_, field) => field === 'applicationName' ? applicationName : name).trim();
    const intro = render(combo?.intro);
    const outro = render(combo?.outro);
    const lines = [description, intro, outro, demo?.result, ...(demo?.steps.map(({ instruction }) => instruction) ?? [])];
    if (intro) lines.push(intro + '\n\n' + description);
    for (const line of lines) {
      if (!line) continue;
      const text = line.trim();
      if (!byText.has(text)) byText.set(text, new Set());
      byText.get(text).add(copy.permission);
    }
    registered.push({
      name, preview: !!demo?.preview,
      commands: new Set([name, ...(copy.aliases ?? []), ...(explainer?.aliases ?? [])].map(normalize)),
    });
  }

  for (const demo of demos) if (!usedDemos.has(demo.id)) add(demo, demo);
  for (const explainer of explainers) if (!usedExplainers.has(explainer.id)) add(explainer);
  for (const combo of combos) {
    const demo = demos.find(({ id }) => id === combo.demoId);
    const explainer = explainers.find(({ id }) => id === combo.explainerId);
    if (!demo || (combo.explainerId && !explainer) ||
        (explainer?.permission && explainer.permission !== demo.permission))
      throw new Error('Invalid Navigator combo: ' + combo.id);
    add(demo, demo, combo, explainer);
  }
  return {
    findQuestion(question) {
      const requested = normalize(question);
      return registered.find(({ commands }) => commands.has(requested));
    },
    /** Undefined means the line is not part of the configured catalogue. */
    approve(text, hasPermission) {
      const permissions = byText.get(text.trim());
      return permissions && [...permissions].some((permission) => !permission || hasPermission(permission) === true);
    },
  };
}
