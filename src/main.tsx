import './ui/fonts';
import './ui/theme.css';
import { boot } from './app/bootstrap';

const parent = document.getElementById('app');
if (!parent) throw new Error('#app is missing from index.html');
void boot(parent);
