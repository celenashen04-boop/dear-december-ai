import type { Metadata } from 'next';
import './globals.css';
import { Fraunces } from 'next/font/google';
// Warm serif for headings; Caveat handwriting is kept only for a few small margin notes.
const serif = Fraunces({ subsets: ['latin'], style: ['normal', 'italic'], axes: ['SOFT', 'opsz'], variable: '--f-serif' });
export const metadata: Metadata = {
  title: 'Dear December — a little place for your feelings',
  description: 'Write an anonymous Christmas letter, seal it with a little love, and let your feelings find a place in the world.',
  icons: { icon: '/favicon.svg' },
};
export default function RootLayout({children}: Readonly<{children:React.ReactNode}>) {
  return <html lang="en" className={serif.variable}><body>{children}</body></html>;
}
