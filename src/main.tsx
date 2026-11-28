import { render } from 'preact';

function App() {
  return <div style={{ color: '#c9b79c', background: '#0b0a0c', height: '100vh', display: 'grid', placeItems: 'center', fontFamily: 'monospace' }}>DungeonSlash</div>;
}

render(<App />, document.getElementById('app')!);
