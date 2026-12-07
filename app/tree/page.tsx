import type { Metadata } from 'next';
import TreeMonitor from './TreeMonitor';
import './tree.css';

export const metadata: Metadata = { title: 'Tree monitor · Dear December' };
export default function TreePage() { return <TreeMonitor />; }
