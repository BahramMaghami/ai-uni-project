import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Yahtzee | پروژهٔ هوش مصنوعی',
  description: 'عامل هوشمند یاتزی با Expectimax، هرس و ارزیابی عملکرد',
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="fa" dir="rtl">
      <body>{children}</body>
    </html>
  )
}
