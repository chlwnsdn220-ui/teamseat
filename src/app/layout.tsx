import type { Metadata, Viewport } from 'next';
import { Noto_Sans_KR } from 'next/font/google';
import './globals.css';

const notoSansKr = Noto_Sans_KR({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-sans-kr',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'TeamSeat | 부서 회식 자리배치',
    template: '%s | TeamSeat',
  },
  description:
    '사다리 타기, 공뽑기, 원판 룰렛으로 공정하고 깔끔하게 정하는 실시간 팀 회식 자리배치 서비스',
  openGraph: {
    title: 'TeamSeat - 부서 회식 자리배치',
    description:
      '링크 하나로 팀원들과 실시간으로 회식 자리를 공정하게 배정해 보세요.',
    type: 'website',
    locale: 'ko_KR',
    siteName: 'TeamSeat',
  },
  twitter: {
    card: 'summary',
    title: 'TeamSeat - 부서 회식 자리배치',
    description:
      '링크 하나로 팀원들과 실시간으로 회식 자리를 공정하게 배정해 보세요.',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#0f172a',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className={notoSansKr.variable}>
      <body className="min-h-dvh bg-slate-50 text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
