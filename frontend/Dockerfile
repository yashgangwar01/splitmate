# Base Node image
FROM node:18-alpine

WORKDIR /app

# Copy package descriptors first to cache NPM layers
COPY package.json ./
RUN npm install

# Copy source assets
COPY . .

# Expose local Vite port
EXPOSE 5173

# Dev server default run command
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
