// Feed transitions are swipeable pages too. Find the requested post by
// post position, independent of how many transition pages precede it.
export function scrollToFeedPost(page, index) {
    return page.locator("[data-fy-pager] [data-fy-page]").nth(index).evaluate(post => {
        post.parentElement.scrollTo({ top: post.offsetTop, behavior: "instant" });
    });
}
