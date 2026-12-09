import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const content = JSON.parse(fs.readFileSync(path.join(root, 'data/site-content.json'), 'utf8'));

export const brand = content.brand;
export const slogan = content.slogan;
export const contacts = content.contacts;
export const services = content.services;
export const studies = content.studies;
export const github = '#contact';
