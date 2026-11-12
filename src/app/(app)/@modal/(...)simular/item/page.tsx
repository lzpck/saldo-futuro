import { Modal } from "@/components/modal";
import { itemView } from "@/app/(app)/simular/item/item-view";

export default async function SimulatorItemModal({ searchParams }: { searchParams: Promise<{ c?: string; i?: string }> }) {
  const { title, body } = itemView(await searchParams);
  return <Modal title={title}>{body}</Modal>;
}
