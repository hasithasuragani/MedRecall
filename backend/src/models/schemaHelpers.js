import mongoose from "mongoose";
import { v4 as uuidv4 } from "uuid";

export function baseSchemaOptions() {
  return {
    versionKey: false,
    toJSON: {
      virtuals: true,
      transform: (_doc, ret) => {
        ret.id = ret._id;
        delete ret._id;
        return ret;
      },
    },
  };
}

export function uuidPrimaryKey() {
  return {
    type: String,
    default: uuidv4,
  };
}

export { mongoose };
