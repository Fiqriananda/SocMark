ALTER TABLE "post_product_tags" DROP CONSTRAINT "post_product_tags_product_id_fkey";

ALTER TABLE "posts" DROP CONSTRAINT "posts_author_id_fkey";

DROP INDEX "posts_author_id_idx";

ALTER TABLE "post_likes" DROP CONSTRAINT "post_likes_pkey",
ADD CONSTRAINT "post_likes_pkey" PRIMARY KEY ("user_id", "post_id");

ALTER TABLE "post_product_tags" DROP COLUMN "media_index",
DROP COLUMN "x_coordinate_pct",
DROP COLUMN "y_coordinate_pct",
ADD COLUMN     "coordinate_x" DECIMAL(5,2) NOT NULL,
ADD COLUMN     "coordinate_y" DECIMAL(5,2) NOT NULL,
ADD COLUMN     "creator_id" UUID NOT NULL,
ADD COLUMN     "is_active" BOOLEAN DEFAULT true,
ADD COLUMN     "time_end_sec" DECIMAL(6,2),
ADD COLUMN     "time_start_sec" DECIMAL(6,2) DEFAULT 0.00,
ADD COLUMN     "variant_id" UUID;

ALTER TABLE "posts" DROP COLUMN "author_id",
DROP COLUMN "comment_count",
DROP COLUMN "is_shoppable",
DROP COLUMN "like_count",
DROP COLUMN "media_urls",
DROP COLUMN "post_type",
DROP COLUMN "share_count",
ADD COLUMN     "comments_count" INTEGER DEFAULT 0,
ADD COLUMN     "likes_count" INTEGER DEFAULT 0,
ADD COLUMN     "media_type" VARCHAR(20) NOT NULL DEFAULT 'VIDEO',
ADD COLUMN     "media_url" TEXT NOT NULL,
ADD COLUMN     "playback_metadata" JSONB DEFAULT '{"duration": 0, "aspect_ratio": "9:16", "hls_resolutions": ["720p", "1080p"]}',
ADD COLUMN     "shares_count" INTEGER DEFAULT 0,
ADD COLUMN     "status" VARCHAR(20) NOT NULL DEFAULT 'READY',
ADD COLUMN     "thumbnail_url" TEXT NOT NULL,
ADD COLUMN     "user_id" UUID NOT NULL,
ALTER COLUMN "updated_at" SET DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE "feed_attribution_events" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "post_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "event_type" VARCHAR(50) NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_attribution_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cart_items" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "source_post_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_attribution_post_product" ON "feed_attribution_events"("post_id", "product_id");

CREATE INDEX "idx_cart_items_user_id" ON "cart_items"("user_id");

CREATE INDEX "idx_cart_items_source_post" ON "cart_items"("source_post_id");

CREATE UNIQUE INDEX "cart_items_user_id_product_id_variant_id_key" ON "cart_items"("user_id", "product_id", "variant_id");

CREATE UNIQUE INDEX "post_product_tags_post_id_product_id_variant_id_key" ON "post_product_tags"("post_id", "product_id", "variant_id");

CREATE INDEX "idx_posts_user_id" ON "posts"("user_id");

CREATE INDEX "idx_posts_status" ON "posts"("status");

ALTER TABLE "posts" ADD CONSTRAINT "posts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "post_product_tags" ADD CONSTRAINT "post_product_tags_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "post_product_tags" ADD CONSTRAINT "post_product_tags_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "post_product_tags" ADD CONSTRAINT "post_product_tags_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "feed_attribution_events" ADD CONSTRAINT "feed_attribution_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "feed_attribution_events" ADD CONSTRAINT "feed_attribution_events_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "feed_attribution_events" ADD CONSTRAINT "feed_attribution_events_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_source_post_id_fkey" FOREIGN KEY ("source_post_id") REFERENCES "posts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER INDEX "post_product_tags_post_id_idx" RENAME TO "idx_post_product_tags_post_id";

ALTER INDEX "post_product_tags_product_id_idx" RENAME TO "idx_post_product_tags_product_id";

ALTER INDEX "posts_created_at_idx" RENAME TO "idx_posts_created_at";
