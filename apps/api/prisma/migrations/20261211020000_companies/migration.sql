CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "name" VARCHAR(75) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_memberships" (
    "user_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    CONSTRAINT "company_memberships_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "company_memberships_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "company_memberships_company_id_fkey"
        FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "company_memberships_company_id_idx" ON "company_memberships"("company_id");
