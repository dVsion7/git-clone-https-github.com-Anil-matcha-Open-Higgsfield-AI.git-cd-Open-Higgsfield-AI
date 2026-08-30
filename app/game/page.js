import RunnerGame from '@/src/components/game/RunnerGame';

export const metadata = {
  title: "Pip's Pounce Run — a colorful 2D pouncing runner",
  description:
    'An original side-scrolling runner: pounce on critters, dodge obstacles, and collect apples, stars and gems through colorful, Pixar-inspired worlds.',
};

export default function GamePage() {
  return <RunnerGame />;
}
