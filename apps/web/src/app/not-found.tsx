import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-24 text-center">
      <h1 className="text-2xl font-semibold">Не найдено</h1>
      <Link href="/" className="btn mt-6">На главную</Link>
    </div>
  );
}
