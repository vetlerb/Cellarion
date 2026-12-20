import { render } from '@testing-library/react';
import { Globe, Gift } from 'lucide-react';
import { KPICard } from './Statistics';

// The figures at the top of the statistics page draw a Lucide icon, not an
// emoji: in the card's accent colour when it has one, else muted.

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k) => k }) }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({}) }));

test('a card draws its icon, decorative, in the accent colour', () => {
  const { container } = render(<KPICard icon={Globe} label="Countries" value="6" accentColor="#6EC6C6" />);
  const box = container.querySelector('.kpi-icon');
  const svg = box.querySelector('svg.icon');
  expect(svg).toHaveAttribute('aria-hidden', 'true');
  expect(box.style.color).toBe('rgb(110, 198, 198)');
  expect(box.textContent).toBe('');
});

test('a card without an accent leaves the icon in the muted colour from CSS', () => {
  const { container } = render(<KPICard icon={Gift} label="Gifted" value="1" />);
  expect(container.querySelector('.kpi-icon').getAttribute('style')).toBeNull();
  expect(container.querySelector('.kpi-icon svg.icon')).not.toBeNull();
});
