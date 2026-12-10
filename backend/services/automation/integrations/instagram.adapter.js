import axios from "axios";

const META_GRAPH_API = "https://graph.facebook.com/v21.0";

export async function discoverInstagramBusinessAccount(accessToken) {
  const { data } = await axios.get(`${META_GRAPH_API}/me/accounts`, {
    params: {
      fields: "id,name,instagram_business_account{id,username,name,profile_picture_url}",
      access_token: accessToken,
    },
    timeout: 12000,
  });

  const pageWithIg = (data.data || []).find(
    (page) => page.instagram_business_account?.id
  );
  if (!pageWithIg) {
    throw new Error(
      "No eligible Instagram Professional (Business/Creator) account linked to a Facebook Page was found."
    );
  }
  const ig = pageWithIg.instagram_business_account;
  return {
    accountIdentifier: ig.id,
    accountName: ig.username || ig.name || "Instagram Business",
    metadata: {
      pageId: pageWithIg.id,
      pageName: pageWithIg.name,
      igUserId: ig.id,
      username: ig.username || "",
    },
  };
}

export async function publishInstagramPost(
  accessToken,
  { igUserId, imageUrl, caption }
) {
  if (!igUserId) {
    throw new Error(
      "Missing Instagram Business Account ID. Reconnect an eligible Professional account."
    );
  }
  if (!imageUrl || !/^https:\/\//i.test(imageUrl)) {
    throw new Error(
      "Official Instagram Graph API requires a publicly reachable HTTPS imageUrl."
    );
  }

  const containerRes = await axios.post(
    `${META_GRAPH_API}/${encodeURIComponent(igUserId)}/media`,
    null,
    {
      params: {
        image_url: imageUrl,
        caption: caption || "",
        access_token: accessToken,
      },
      timeout: 15000,
    }
  );

  const creationId = containerRes.data?.id;
  if (!creationId) {
    throw new Error("Instagram media container creation did not return an ID.");
  }

  const publishRes = await axios.post(
    `${META_GRAPH_API}/${encodeURIComponent(igUserId)}/media_publish`,
    null,
    {
      params: {
        creation_id: creationId,
        access_token: accessToken,
      },
      timeout: 15000,
    }
  );

  return {
    externalActionId: publishRes.data?.id || creationId,
    mediaId: publishRes.data?.id,
    creationId,
  };
}
