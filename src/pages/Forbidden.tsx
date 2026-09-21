import { Card, CardContent } from "@/components/ui/card";
import { ShieldAlert } from "lucide-react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";

export default function Forbidden() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="card-layered w-full max-w-md rounded-2xl">
        <CardContent className="flex flex-col items-center p-10 text-center">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
            <ShieldAlert className="size-6" />
          </div>
          <h1 className="mt-4 text-xl font-semibold">{t("Access denied")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {t("Your role doesn't have permission to view this page.")}
          </p>
          <Button className="mt-6" onClick={() => navigate("/app")}>
            {t("Back to overview")}
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
