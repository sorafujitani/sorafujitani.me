import { expect, test } from 'bun:test';
import { blogMarkdown } from '../src/lib/markdown.mjs';

const processor = blogMarkdown()?.processor;
if (!processor) throw new Error('Missing blog Markdown processor');
const renderer = await processor.createRenderer({});

test('a blank line separates only the following item, including after nested lists', async () => {
  const { code } = await renderer.render([
    '3. First',
    '4. Second',
    '   - Child',
    '   - Next child',
    '',
    '   - Separate child',
    '5. Third',
    '   - Last child',
    '',
    '6. Fourth',
    '7. Fifth',
  ].join('\n'));

  expect(code).toContain('<ol start="3">');
  expect(code.match(/<li\b[^>]*>/g)?.map(tag => tag.includes('data-list-gap'))).toEqual([
    false, false, false, false, true, false, false, true, false,
  ]);
});

test('blank lines within an item survive without changing task checkboxes or soft breaks', async () => {
  const { code } = await renderer.render('- [x] First\n  continued\n\n  Another paragraph\n\n- [ ] Second');
  expect(code).toContain('First<br>');
  expect(code).toMatch(/<p data-list-gap[^>]*>Another paragraph/);
  expect(code).toMatch(/<li [^>]*data-list-gap[^>]*>\s*<p><input type="checkbox" disabled> Second/);
  expect(code.match(/class="task-list-item"/g)).toHaveLength(2);
});
