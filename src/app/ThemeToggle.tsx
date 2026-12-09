import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTheme } from './ThemeProvider';

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const label =
    theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap';
  const Icon = theme === 'dark' ? Sun : Moon;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={toggleTheme}
    >
      <Icon aria-hidden className="size-5" />
    </Button>
  );
}
