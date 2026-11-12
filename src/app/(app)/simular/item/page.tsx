import { FormPage } from "@/components/form-page";
import { itemView } from "./item-view";

export default async function SimulatorItemPage({ searchParams }: { searchParams: Promise<{ c?: string; i?: string }> }) {
  const { title, body } = itemView(await searchParams);
  return <FormPage title={title}>{body}</FormPage>;
}
