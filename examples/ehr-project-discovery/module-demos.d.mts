export interface EhrModuleDemo {
  id: string;
  tab: string;
  name: string;
  panel: string;
  aliases: readonly string[];
  overview: string;
}

export function findModuleDemo(demos: readonly EhrModuleDemo[], question: string): EhrModuleDemo | undefined;
export function moduleDemoLines(demo: EhrModuleDemo): {
  intro: string; description: string; open: string; overview: string; result: string; outro: string;
};
