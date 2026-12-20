import { render, screen, fireEvent } from '@testing-library/react';
import HBarChart from './HBarChart';

// A row shows `label(item)` (the reader's name for a country, say), while the
// click still gets the item itself, so a filter keeps the stored name.

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k) => k }) }));

const DATA = [{ name: 'Italy', count: 4 }, { name: 'Langhe', count: 1 }];

test('a row shows its name by default', () => {
  render(<HBarChart data={DATA} />);
  expect(screen.getByText('Italy')).toBeInTheDocument();
});

test('a row shows the label, and the click gets the item with its stored name', () => {
  const onItemClick = vi.fn();
  const label = (d) => ({ Italy: 'Italia' }[d.name] || d.name);
  render(<HBarChart data={DATA} label={label} onItemClick={onItemClick} />);
  expect(screen.getByText('Italia')).toHaveAttribute('title', 'Italia');
  expect(screen.getByText('Langhe')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Italia'));
  expect(onItemClick).toHaveBeenCalledWith(DATA[0]);
});

test('a bar with types splits into one part per type, in the given order, with a title', () => {
  const data = [{ name: 'France', count: 4, types: { white: 2, red: 1, sparkling: 1 } }];
  const segments = { order: ['red', 'white', 'sparkling'], colors: { red: 'R', white: 'W', sparkling: 'S' }, label: (k) => k.toUpperCase() };
  const { container } = render(<HBarChart data={data} segments={segments} />);
  const parts = [...container.querySelectorAll('.hbar-part')];
  expect(parts.map((p) => p.getAttribute('title'))).toEqual(['RED: 1', 'WHITE: 2', 'SPARKLING: 1']);
  expect(parts[1].style.flexGrow).toBe('2');
});

test('split bars get a legend of the types shown, in the given order', () => {
  const data = [
    { name: 'France', count: 3, types: { white: 2, red: 1 } },
    { name: 'Italy', count: 1, types: { red: 1 } },
  ];
  const segments = { order: ['red', 'white', 'sparkling'], colors: { red: 'R', white: 'W', sparkling: 'S' }, label: (k) => k.toUpperCase() };
  const { container } = render(<HBarChart data={data} segments={segments} />);
  const items = [...container.querySelectorAll('.hbar-legend .consumption-legend-item')];
  expect(items.map((i) => i.textContent)).toEqual(['RED', 'WHITE']);
});

test('a chart without segments has no legend', () => {
  const { container } = render(<HBarChart data={DATA} />);
  expect(container.querySelector('.hbar-legend')).toBeNull();
});
