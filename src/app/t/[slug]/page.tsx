import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublicTour } from "@/lib/tours";
import { TourView } from "./TourView";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tour = await loadPublicTour((await params).slug, false);
  return { title: tour ? `${tour.project.title} em 3D` : "Tour", robots: { index: false } };
}

export default async function TourPage({ params }: Props) {
  const tour = await loadPublicTour((await params).slug, true);
  if (!tour) notFound();
  const contact = tour.agentContact ?? "";
  const phone = contact.replace(/\D/g, "");
  const href = contact.includes("@") ? `mailto:${contact}` : phone.length >= 10 ? `https://wa.me/${phone.length <= 11 ? "55" + phone : phone}` : null;
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{tour.project.title}</h1>
          <p className="text-sm text-muted">{[tour.project.address, tour.project.price_label].filter(Boolean).join(" · ")}</p>
        </div>
        {tour.agentName && (
          <div className="text-right text-sm">
            <p className="font-medium">{tour.agentName}</p>
            {href && <a href={href} className="btn-primary mt-1" rel="noopener noreferrer" target="_blank">Falar com o corretor</a>}
          </div>
        )}
      </div>
      <TourView rooms={tour.rooms} />
      <p className="mt-3 text-center text-xs text-muted">Arraste para olhar em volta. Feito com RoomScan.</p>
    </main>
  );
}
