import { AppProvider } from './store.tsx';
import { useRoute } from './routes.ts';
import { Layout } from './components/Layout.tsx';
import { Floor, RecordedFloor } from './components/Floor.tsx';
import { Decisions } from './components/Decisions.tsx';
import { Work } from './components/Work.tsx';
import { Proof } from './components/Proof.tsx';
import { Memory } from './components/Memory.tsx';
import { Costs } from './components/Costs.tsx';
import { Setup } from './components/Setup.tsx';

function Router() {
  const route = useRoute();
  switch (route.page) {
    case 'floor': return <Floor />;
    case 'decisions': return <Decisions />;
    case 'work': return <Work id={route.id} />;
    case 'proof': return <Proof id={route.id} />;
    case 'memory': return <Memory />;
    case 'costs': return <Costs />;
    case 'setup': return <Setup />;
    case 'recorded': return <RecordedFloor />;
    default: return <Floor />;
  }
}

export function App() {
  return (
    <AppProvider>
      <Layout>
        <Router />
      </Layout>
    </AppProvider>
  );
}
