import { Suspense } from "react";
import { DrugLookup } from "@/components/DrugLookup";

export default function Page() {
  return (
    <Suspense>
      <DrugLookup />
    </Suspense>
  );
}
