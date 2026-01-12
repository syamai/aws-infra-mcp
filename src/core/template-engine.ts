/**
 * Template Engine - Handlebars wrapper for CDK code generation
 */

import Handlebars from 'handlebars';

// Register custom helpers
Handlebars.registerHelper('pascalCase', (str: string) => {
  if (!str) return '';
  return str
    .split(/[-_\s]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join('');
});

Handlebars.registerHelper('camelCase', (str: string) => {
  if (!str) return '';
  const pascal = str
    .split(/[-_\s]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join('');
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
});

Handlebars.registerHelper('kebabCase', (str: string) => {
  if (!str) return '';
  return str
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replace(/[\s_]+/g, '-')
    .toLowerCase();
});

Handlebars.registerHelper('snakeCase', (str: string) => {
  if (!str) return '';
  return str
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .toLowerCase();
});

Handlebars.registerHelper('uppercase', (str: string) => {
  return str?.toUpperCase() ?? '';
});

Handlebars.registerHelper('lowercase', (str: string) => {
  return str?.toLowerCase() ?? '';
});

Handlebars.registerHelper('json', (obj: unknown) => {
  return JSON.stringify(obj, null, 2);
});

Handlebars.registerHelper('jsonInline', (obj: unknown) => {
  return JSON.stringify(obj);
});

Handlebars.registerHelper('indent', (str: string, spaces: number) => {
  const indent = ' '.repeat(spaces);
  return str
    .split('\n')
    .map((line) => indent + line)
    .join('\n');
});

Handlebars.registerHelper('ifEquals', function (this: unknown, a: unknown, b: unknown, options: Handlebars.HelperOptions) {
  if (a === b) {
    return options.fn(this);
  }
  return options.inverse(this);
});

Handlebars.registerHelper('ifNotEmpty', function (this: unknown, arr: unknown[], options: Handlebars.HelperOptions) {
  if (arr && arr.length > 0) {
    return options.fn(this);
  }
  return options.inverse(this);
});

Handlebars.registerHelper('length', (arr: unknown[]) => {
  return arr?.length ?? 0;
});

Handlebars.registerHelper('inc', (num: number) => {
  return num + 1;
});

Handlebars.registerHelper('times', function (this: unknown, n: number, options: Handlebars.HelperOptions) {
  let result = '';
  for (let i = 0; i < n; i++) {
    const context = typeof this === 'object' && this !== null ? { ...this as object, index: i } : { index: i };
    result += options.fn(context);
  }
  return result;
});

export class TemplateEngine {
  private compiledTemplates: Map<string, Handlebars.TemplateDelegate> = new Map();

  /**
   * Compile and cache a template
   */
  compile(name: string, source: string): void {
    const compiled = Handlebars.compile(source, { noEscape: true });
    this.compiledTemplates.set(name, compiled);
  }

  /**
   * Render a compiled template with context
   */
  render(name: string, context: Record<string, unknown>): string {
    const template = this.compiledTemplates.get(name);
    if (!template) {
      throw new Error(`Template not found: ${name}`);
    }
    return template(context);
  }

  /**
   * Compile and render in one step
   */
  renderString(source: string, context: Record<string, unknown>): string {
    const template = Handlebars.compile(source, { noEscape: true });
    return template(context);
  }

  /**
   * Register a partial template
   */
  registerPartial(name: string, source: string): void {
    Handlebars.registerPartial(name, source);
  }

  /**
   * Check if a template is compiled
   */
  hasTemplate(name: string): boolean {
    return this.compiledTemplates.has(name);
  }

  /**
   * Clear all compiled templates
   */
  clearTemplates(): void {
    this.compiledTemplates.clear();
  }
}

// Export singleton instance
export const templateEngine = new TemplateEngine();
