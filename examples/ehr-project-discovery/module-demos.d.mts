export interface EhrModuleDemo {
  id: string;
  tab: string;
  name: string;
  panel: string;
  aliases: readonly string[];
  overview: string;
  permission?: string;
  preview?: boolean;
  dialog?: string;
  steps?: readonly {
    label: string;
    selector: string;
    text?: string;
    instruction: string;
    opens?: string;
  }[];
}

export function findModuleDemo(demos: readonly EhrModuleDemo[], question: string): EhrModuleDemo | undefined;
export function moduleDemoLines(demo: EhrModuleDemo): {
  intro: string; description: string; open: string; overview: string; result: string; outro: string;
  steps: readonly string[];
};
