import Viewer from '../../components/Viewer.jsx';

export const metadata = {
  title: 'Viewer film perjalanan',
  description: 'Tonton perjalananmu jadi film peta 28 detik, pilih rentang tanggal, dan jelajahi tiap chapter.',
};

export default async function ViewerPage({ searchParams }) {
  const sp = (await searchParams) || {};
  const demo = sp.demo === '1' || sp.demo === 'true' || sp.example === '1' || sp.sample === '1';
  return (
    <>
      <link rel="stylesheet" href="/vendor/maplibre-gl.css" precedence="default" />
      <Viewer demo={demo} />
    </>
  );
}
