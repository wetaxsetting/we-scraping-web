import { redirect } from "next/navigation";

/** Old sign-up address — sign-up is now the 3-step `/signup` (UI Spec v1.4 A2). Kept so saved links still work. */
export default function RegisterPage() {
    redirect("/signup");
}
