import { notFound } from "next/navigation";
import { loadPublicTour } from "@/lib/tours";
import { TourView } from "../TourView";

export const metadata = { robots: { index: false } };

export default async function EmbedPage({ params }: { params: Promise<{ slug: string }> }) {
  const tour = await loadPublicTour((await params).slug, true);
  if (!tour) notFound();
  return (
    <main className="flex h-screen flex-col bg-white p-2">
      <TourView rooms={tour.rooms} compact />
    </main>
  );
}
