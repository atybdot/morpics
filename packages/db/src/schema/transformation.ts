import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { mimeEnum } from "./enums";
import { image } from "./images";

export const transformation = pgTable(
  "transformation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    imageId: uuid("image_id")
      .notNull()
      .references(() => image.id, { onDelete: "cascade" }),
    key: text("img_key").notNull(),
    bucket: text("bucket_slug").notNull(),
    transformation_query: text("transformation_query").notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("transformation_image_id_idx").on(table.imageId),
    uniqueIndex("transformation_cache_lookup_idx").on(
      table.bucket,
      table.key,
      table.transformation_query,
    ),
  ],
);
export const transformation_metadata = pgTable("transformation_metadata", {
  id: uuid("id").primaryKey().defaultRandom(),
  transformationId: uuid("transformation_id")
    .notNull()
    .references(() => transformation.id, {
      onDelete: "cascade",
    })
    .unique(),
  fileSize: integer("file_size").notNull(),
  width: integer("width"),
  height: integer("height"),
  rotate: integer("rotation"),
  mimetype: mimeEnum("mimetype"),
  quality: integer("quality"),
});

export const filters = pgTable("filters", {
  id: uuid("id").primaryKey().defaultRandom(),
  transformationMetadataId: uuid("transformation_metadata_id")
    .notNull()
    .references(() => transformation_metadata.id, { onDelete: "cascade" })
    .unique(),
  blur: integer("blur"),
  grayscale: boolean("grayscale"),
});
