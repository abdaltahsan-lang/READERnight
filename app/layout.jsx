import "./style.css";

export const metadata = {
  title: "Nightiex Reader",
  description: "A private reading library for documents and comics."
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover"
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}