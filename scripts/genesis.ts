// Writes day-0 city data (no news yet). Run once: npm run genesis
import { mkdirSync, writeFileSync } from 'node:fs';
import { fillerEvents, seedCity } from '../shared/city';
const day = new Date().toISOString().slice(0, 10);
mkdirSync('public/data', { recursive: true });
const city = seedCity(day);
city.updatedAt = new Date().toISOString();
writeFileSync('public/data/city.json', JSON.stringify(city, null, 1) + '\n');
writeFileSync('public/data/events.json', JSON.stringify(fillerEvents(day, 3), null, 1) + '\n');
writeFileSync('public/data/buildings.json', '[]\n');
console.log('genesis written');
