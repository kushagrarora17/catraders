CREATE TABLE "mcp_operators" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(320) NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"google_issuer" varchar(255),
	"google_subject" varchar(255),
	"microsoft_issuer" varchar(255),
	"microsoft_subject" varchar(255),
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_operators_email_unique" UNIQUE("email"),
	CONSTRAINT "mcp_operators_email_normalized" CHECK ("mcp_operators"."email" = lower(btrim("mcp_operators"."email"))),
	CONSTRAINT "mcp_operators_google_binding" CHECK (("mcp_operators"."google_issuer" IS NULL) = ("mcp_operators"."google_subject" IS NULL)),
	CONSTRAINT "mcp_operators_microsoft_binding" CHECK (("mcp_operators"."microsoft_issuer" IS NULL) = ("mcp_operators"."microsoft_subject" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_mcp_operators_microsoft_identity" ON "mcp_operators" USING btree ("microsoft_issuer","microsoft_subject");--> statement-breakpoint
CREATE FUNCTION "mcp_operators_new_revision"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Every edit, a restore included, gets a new revision so earlier grants stay invalid.
  NEW.revision := gen_random_uuid();
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "mcp_operators_new_revision" BEFORE UPDATE ON "mcp_operators"
  FOR EACH ROW EXECUTE FUNCTION "mcp_operators_new_revision"();
--> statement-breakpoint
REVOKE ALL ON TABLE public.mcp_operators FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'catraders_app') THEN
    REVOKE ALL ON TABLE public.mcp_operators FROM catraders_app;
    GRANT SELECT ON TABLE public.mcp_operators TO catraders_app;
  END IF;
END
$$;
