import { render } from 'preact';
import { App } from './app/App';
import './styles/index.css';

const root = document.getElementById('app');

if (!root) {
  throw new Error('Missing #app mount node');
}

render(<App />, root);
